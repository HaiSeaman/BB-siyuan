/**
 * Token 用量统计与本地轻量账本。
 *
 * 设计目标：
 *   1. 单独存 usage.json，按「本地日期 + API名·模型名」汇总，不存聊天正文，不随时间膨胀。
 *   2. 避开 sessions.json 的 30 条上限和「清空历史」影响，多年数据也能稳定累计。
 *   3. 全部使用电脑本地时区计算日/周/月/年，避免跨零点跑偏。
 */
import { estimateTokens } from "./tokens";

/** 单条消息或单次请求的 token 用量 */
export interface TokenUsage {
    /** 输入 token（已含缓存读取/写入，代表总输入口径） */
    input: number;
    /** 输出 token（已含思考 token，代表总输出口径） */
    output: number;
    /** 总 token（优先取接口返回值，缺失时为 input + output） */
    total: number;
    /** 为 true 表示未拿到接口真实用量，按字数粗略估算兜底 */
    estimated?: boolean;
    /** 可选：缓存读取 token（仅用于悬停明细提示，不重复计入 input） */
    cacheRead?: number;
    /** 可选：缓存写入 token（仅用于悬停明细提示，不重复计入 input） */
    cacheWrite?: number;
    /** 可选：思考 token（仅用于悬停明细提示，不重复计入 output） */
    reasoning?: number;
    /** 可选：附加说明（如生图未返回用量） */
    note?: string;
}

/** 某个日期下某个模型的累加桶 */
export interface UsageBucket {
    input: number;
    output: number;
    total: number;
    requests: number;
    estimatedCount: number;
    imageCount: number;
}

/** 持久化在 usage.json 中的账本 */
export interface UsageStore {
    version: 1;
    /** 外层键为本地日期 "YYYY-MM-DD"，内层键为 "API名 · 模型名" */
    days: Record<string, Record<string, UsageBucket>>;
}

export type UsagePeriod = "day" | "week" | "month" | "year";

export interface UsageTotals {
    input: number;
    output: number;
    total: number;
    requests: number;
    estimatedCount: number;
    imageCount: number;
}

export interface UsageRow extends UsageTotals {
    key: string;
    label: string;
    subLabel?: string;
    isCurrent?: boolean;
}

export interface ModelUsageRow extends UsageTotals {
    modelKey: string;
    /** 占当前列表总 token 的百分比（0~100） */
    share: number;
}

export interface UsageReport {
    period: UsagePeriod;
    rows: UsageRow[];
    /** 当前表格可见行小计 */
    windowTotal: UsageTotals;
    /** 超出当前显示窗口的更早历史小计（year 维度恒为 0） */
    olderTotal: UsageTotals;
    /** 全部历史（所有有记录的时间）总计 */
    grandTotal: UsageTotals;
    /** 今日总计 */
    todayTotal: UsageTotals;
    /** 按当前窗口汇总的模型排行 */
    modelsWindow: ModelUsageRow[];
    /** 按全部时间汇总的模型排行 */
    modelsAll: ModelUsageRow[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanInt(v: unknown): number {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n);
}

/** 生成空账本 */
export function emptyUsageStore(): UsageStore {
    return { version: 1, days: {} };
}

/** 生成空汇总对象 */
export function emptyTotals(): UsageTotals {
    return { input: 0, output: 0, total: 0, requests: 0, estimatedCount: 0, imageCount: 0 };
}

/** 规范化单条 TokenUsage；无有效数值且不是合法估算对象时返回 undefined */
export function normalizeUsage(raw: unknown): TokenUsage | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const o = raw as Record<string, unknown>;
    const input = cleanInt(o.input);
    const output = cleanInt(o.output);
    const rawTotal = cleanInt(o.total);
    const total = rawTotal > 0 ? rawTotal : input + output;
    if (input === 0 && output === 0 && total === 0 && !o.estimated && !o.note) return undefined;

    const out: TokenUsage = { input, output, total };
    if (o.estimated) out.estimated = true;
    const cacheRead = cleanInt(o.cacheRead);
    const cacheWrite = cleanInt(o.cacheWrite);
    const reasoning = cleanInt(o.reasoning);
    if (cacheRead > 0) out.cacheRead = cacheRead;
    if (cacheWrite > 0) out.cacheWrite = cacheWrite;
    if (reasoning > 0) out.reasoning = reasoning;
    if (typeof o.note === "string" && o.note.trim()) out.note = o.note.trim().slice(0, 120);
    return out;
}

/** 清洗从磁盘读回的账本，防止脏数据或旧版本导致报错 */
export function normalizeUsageStore(raw: unknown): UsageStore {
    const out = emptyUsageStore();
    if (!raw || typeof raw !== "object") return out;
    const days = (raw as any).days;
    if (!days || typeof days !== "object" || Array.isArray(days)) return out;

    for (const [dateKey, models] of Object.entries(days)) {
        if (!DATE_RE.test(dateKey) || !models || typeof models !== "object" || Array.isArray(models)) continue;
        // 校验真实日历日期，过滤类似 2027-99-99 的脏键
        if (!parseDateKey(dateKey)) continue;
        const cleanModels: Record<string, UsageBucket> = {};
        for (const [rawKey, rawBucket] of Object.entries(models as Record<string, unknown>)) {
            const key = String(rawKey || "").trim().slice(0, 120);
            if (!key || !rawBucket || typeof rawBucket !== "object") continue;
            const b = rawBucket as Record<string, unknown>;
            const input = cleanInt(b.input);
            const output = cleanInt(b.output);
            const total = cleanInt(b.total) || input + output;
            const requests = cleanInt(b.requests);
            const estimatedCount = cleanInt(b.estimatedCount);
            const imageCount = cleanInt(b.imageCount);
            if (total === 0 && requests === 0 && imageCount === 0) continue;
            cleanModels[key] = { input, output, total, requests, estimatedCount, imageCount };
        }
        if (Object.keys(cleanModels).length > 0) {
            out.days[dateKey] = cleanModels;
        }
    }
    return out;
}

/** 构造模型显示键，区分不同 API 下的同名模型 */
export function makeModelKey(apiName: string | undefined, model: string | undefined): string {
    const a = String(apiName || "").trim() || "未命名";
    const m = String(model || "").trim() || "未知模型";
    return `${a} · ${m}`;
}

/** 用字数粗略估算一次聊天请求的 token（拿不到真实用量时的兜底） */
export function estimateChatUsage(inputText: string, outputText: string, reasoningText = ""): TokenUsage {
    const input = estimateTokens(inputText);
    const outContent = estimateTokens(outputText);
    const outReason = estimateTokens(reasoningText);
    const output = outContent + outReason;
    const out: TokenUsage = {
        input,
        output,
        total: input + output,
        estimated: true,
        note: "接口未返回用量，按字数粗略估算",
    };
    if (outReason > 0) out.reasoning = outReason;
    return out;
}

/** 生图接口未返回真实用量时，仅按提示词文本粗估输入（图片本身不瞎编数字） */
export function estimateImageUsage(promptText: string): TokenUsage {
    const input = estimateTokens(promptText);
    return {
        input,
        output: 0,
        total: input,
        estimated: true,
        note: "生图接口未返回用量，仅按提示词粗估输入",
    };
}

/** 合并两条用量（用于多轮工具调用累加） */
export function mergeUsage(a: TokenUsage | undefined, b: TokenUsage | undefined): TokenUsage | undefined {
    const na = normalizeUsage(a);
    const nb = normalizeUsage(b);
    if (!na) return nb;
    if (!nb) return na;
    const out: TokenUsage = {
        input: na.input + nb.input,
        output: na.output + nb.output,
        total: na.total + nb.total,
    };
    if (na.estimated || nb.estimated) out.estimated = true;
    const cacheRead = (na.cacheRead || 0) + (nb.cacheRead || 0);
    const cacheWrite = (na.cacheWrite || 0) + (nb.cacheWrite || 0);
    const reasoning = (na.reasoning || 0) + (nb.reasoning || 0);
    if (cacheRead > 0) out.cacheRead = cacheRead;
    if (cacheWrite > 0) out.cacheWrite = cacheWrite;
    if (reasoning > 0) out.reasoning = reasoning;
    if (na.note || nb.note) {
        out.note = na.note && nb.note && na.note !== nb.note ? `${na.note}；${nb.note}` : na.note || nb.note;
    }
    return out;
}

/** 比较两条用量是否完全一致（给 sameMessages 使用） */
export function sameUsage(a: TokenUsage | undefined, b: TokenUsage | undefined): boolean {
    const na = normalizeUsage(a);
    const nb = normalizeUsage(b);
    if (!na && !nb) return true;
    if (!na || !nb) return false;
    return (
        na.input === nb.input &&
        na.output === nb.output &&
        na.total === nb.total &&
        Boolean(na.estimated) === Boolean(nb.estimated) &&
        (na.cacheRead || 0) === (nb.cacheRead || 0) &&
        (na.cacheWrite || 0) === (nb.cacheWrite || 0) &&
        (na.reasoning || 0) === (nb.reasoning || 0) &&
        (na.note || "") === (nb.note || "")
    );
}

/** 把一条请求结果累加到账本，返回新对象便于 Svelte 触发更新 */
export function recordUsage(
    store: UsageStore,
    entry: { date?: Date; dateKey?: string; modelKey: string; usage: TokenUsage; isImage?: boolean }
): UsageStore {
    const u = normalizeUsage(entry.usage);
    if (!u) return store;
    const dateKey =
        entry.dateKey && DATE_RE.test(entry.dateKey) && parseDateKey(entry.dateKey)
            ? entry.dateKey
            : localDateKey(entry.date || new Date());
    const modelKey = String(entry.modelKey || "").trim() || "未知模型";

    const prevDay = store.days[dateKey] || {};
    const prev = prevDay[modelKey] || emptyTotals();
    const nextBucket: UsageBucket = {
        input: prev.input + u.input,
        output: prev.output + u.output,
        total: prev.total + u.total,
        requests: prev.requests + 1,
        estimatedCount: prev.estimatedCount + (u.estimated ? 1 : 0),
        imageCount: prev.imageCount + (entry.isImage ? 1 : 0),
    };
    return {
        version: 1,
        days: {
            ...store.days,
            [dateKey]: {
                ...prevDay,
                [modelKey]: nextBucket,
            },
        },
    };
}

/** 把 Date 转成本地日期键 "YYYY-MM-DD" */
export function localDateKey(d: Date = new Date()): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

/** 把 "YYYY-MM-DD" 解析为本地零点 Date；非法日历日期返回 null */
function parseDateKey(key: string): Date | null {
    if (!DATE_RE.test(key)) return null;
    const [y, m, d] = key.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
}

/** 获取某天所在自然周的周一（本地零点） */
function startOfWeek(d: Date): Date {
    const dt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = dt.getDay(); // 0=周日, 1=周一...
    const diff = day === 0 ? -6 : 1 - day;
    dt.setDate(dt.getDate() + diff);
    return dt;
}

function addTotals(target: UsageTotals, b: UsageTotals) {
    target.input += b.input;
    target.output += b.output;
    target.total += b.total;
    target.requests += b.requests;
    target.estimatedCount += b.estimatedCount;
    target.imageCount += b.imageCount;
}

function buildModelList(map: Map<string, UsageTotals>): ModelUsageRow[] {
    let sum = 0;
    for (const v of map.values()) sum += v.total;
    const rows: ModelUsageRow[] = [];
    for (const [modelKey, v] of map.entries()) {
        rows.push({
            modelKey,
            ...v,
            share: sum > 0 ? Math.round((v.total / sum) * 1000) / 10 : 0,
        });
    }
    rows.sort((a, b) => b.total - a.total || b.requests - a.requests || a.modelKey.localeCompare(b.modelKey));
    return rows;
}

function shortMD(d: Date): string {
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * 按「日 / 周 / 月 / 年」生成统计报表。
 *   - day  ：近 14 天
 *   - week ：近 8 周（自然周：周一到周日）
 *   - month：近 12 个月
 *   - year ：所有有记录的年份（至少含今年）
 * 同时永远返回 grandTotal（所有时间总计）和 olderTotal（窗口之外更早历史）。
 */
export function buildUsageReport(store: UsageStore, period: UsagePeriod, now: Date = new Date()): UsageReport {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayKey = localDateKey(today);

    const rows: UsageRow[] = [];
    const rowMap = new Map<string, UsageRow>();

    if (period === "day") {
        for (let i = 0; i < 14; i++) {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
            const key = localDateKey(d);
            const row: UsageRow = {
                key,
                label: shortMD(d),
                subLabel: i === 0 ? "今天" : i === 1 ? "昨天" : undefined,
                isCurrent: i === 0,
                ...emptyTotals(),
            };
            rows.push(row);
            rowMap.set(key, row);
        }
    } else if (period === "week") {
        const curMon = startOfWeek(today);
        for (let i = 0; i < 8; i++) {
            const mon = new Date(curMon.getFullYear(), curMon.getMonth(), curMon.getDate() - i * 7);
            const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
            const key = localDateKey(mon);
            const row: UsageRow = {
                key,
                label: `${shortMD(mon)}~${shortMD(sun)}`,
                subLabel: i === 0 ? "本周" : undefined,
                isCurrent: i === 0,
                ...emptyTotals(),
            };
            rows.push(row);
            rowMap.set(key, row);
        }
    } else if (period === "month") {
        for (let i = 0; i < 12; i++) {
            const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            const row: UsageRow = {
                key,
                label: key,
                subLabel: i === 0 ? "本月" : undefined,
                isCurrent: i === 0,
                ...emptyTotals(),
            };
            rows.push(row);
            rowMap.set(key, row);
        }
    } else {
        const yearSet = new Set<number>([today.getFullYear()]);
        for (const dateKey of Object.keys(store.days || {})) {
            const dt = parseDateKey(dateKey);
            if (dt) yearSet.add(dt.getFullYear());
        }
        const years = Array.from(yearSet).sort((a, b) => b - a);
        for (const y of years) {
            const key = String(y);
            const row: UsageRow = {
                key,
                label: `${y} 年`,
                subLabel: y === today.getFullYear() ? "今年" : undefined,
                isCurrent: y === today.getFullYear(),
                ...emptyTotals(),
            };
            rows.push(row);
            rowMap.set(key, row);
        }
    }

    const grandTotal = emptyTotals();
    const windowTotal = emptyTotals();
    const olderTotal = emptyTotals();
    const todayTotal = emptyTotals();
    const modelsAllMap = new Map<string, UsageTotals>();
    const modelsWindowMap = new Map<string, UsageTotals>();

    const bucketKeyFor = (dt: Date, rawKey: string): string => {
        if (period === "day") return rawKey;
        if (period === "week") return localDateKey(startOfWeek(dt));
        if (period === "month") return rawKey.slice(0, 7);
        return String(dt.getFullYear());
    };

    for (const [dateKey, dayModels] of Object.entries(store.days || {})) {
        const dt = parseDateKey(dateKey);
        if (!dt) continue;
        const bKey = bucketKeyFor(dt, dateKey);
        const row = rowMap.get(bKey);
        const isToday = dateKey === todayKey;

        for (const [modelKey, bucket] of Object.entries(dayModels || {})) {
            if (!bucket) continue;
            addTotals(grandTotal, bucket);
            if (isToday) addTotals(todayTotal, bucket);

            const mAll = modelsAllMap.get(modelKey) || emptyTotals();
            addTotals(mAll, bucket);
            modelsAllMap.set(modelKey, mAll);

            if (row) {
                addTotals(row, bucket);
                addTotals(windowTotal, bucket);
                const mWin = modelsWindowMap.get(modelKey) || emptyTotals();
                addTotals(mWin, bucket);
                modelsWindowMap.set(modelKey, mWin);
            } else {
                addTotals(olderTotal, bucket);
            }
        }
    }

    return {
        period,
        rows,
        windowTotal,
        olderTotal,
        grandTotal,
        todayTotal,
        modelsWindow: buildModelList(modelsWindowMap),
        modelsAll: buildModelList(modelsAllMap),
    };
}

/** 整数千分位格式化 */
export function formatNum(n: number | undefined): string {
    const v = Math.round(Number(n) || 0);
    return v.toLocaleString("en-US");
}

/** 消息角标的悬停白话提示 */
export function usageTooltip(u: TokenUsage | undefined): string {
    if (!u) return "";
    const parts = [
        `输入 ${formatNum(u.input)} · 输出 ${formatNum(u.output)} · 总计 ${formatNum(u.total)}`,
    ];
    const extras: string[] = [];
    if (u.cacheRead) extras.push(`缓存读 ${formatNum(u.cacheRead)}`);
    if (u.cacheWrite) extras.push(`缓存写 ${formatNum(u.cacheWrite)}`);
    if (u.reasoning) extras.push(`含思考 ${formatNum(u.reasoning)}`);
    if (extras.length) parts.push(`明细：${extras.join("，")}`);
    parts.push(u.note ? u.note : u.estimated ? "按字数粗略估算，非接口实测" : "接口实测用量");
    return parts.join("\n");
}
