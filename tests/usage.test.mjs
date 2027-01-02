/**
 * Token 用量统计全链路验证：
 *   1. 三家协议（OpenAI / Anthropic / Gemini）流式真实用量解析（含缓存、思考、空 choices、覆盖不翻倍）
 *   2. 生图返回 usage 解析 + 无返回时估算兜底
 *   3. tool-loop 多轮调用累加
 *   4. sessions 持久化与 sameMessages 对 usage 变化敏感
 *   5. usage.json 独立账本：脏数据清洗、本地日期归档、日/周/月/年聚合、跨年总计、模型排行
 */
import { bodyFor, ProviderParser } from "../.test/providers.js";
import { parseImageResponse } from "../.test/image.js";
import { runToolLoop } from "../.test/tool-loop.js";
import { normalizeSessions, sameMessages } from "../.test/sessions.js";
import {
    emptyUsageStore,
    normalizeUsageStore,
    recordUsage,
    buildUsageReport,
    makeModelKey,
    estimateChatUsage,
    estimateImageUsage,
    mergeUsage,
    usageTooltip,
} from "../.test/usage.js";

let pass = 0;
let fail = 0;
function check(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (ok) {
        pass++;
        console.log("  OK   " + name);
    } else {
        fail++;
        console.log("  FAIL " + name);
        console.log("       实际: " + JSON.stringify(actual));
        console.log("       期望: " + JSON.stringify(expected));
    }
}

const baseCfg = {
    baseURL: "http://example.com/v1",
    apiKey: "sk-test",
    model: "gpt-4o",
    temperature: 0.7,
    maxTokens: 2048,
    thinking: "off",
};

console.log("1. OpenAI stream_options 与真实用量解析：");
{
    const ob1 = bodyFor("openai", baseCfg, [{ role: "user", content: "hi" }]);
    check("默认带上 stream_options.include_usage", ob1.stream_options, { include_usage: true });
    const ob2 = bodyFor("openai", baseCfg, [{ role: "user", content: "hi" }], "", [], { omitStreamOptions: true });
    check("重试时可去掉 stream_options", "stream_options" in ob2, false);

    const p = new ProviderParser("openai", () => {}, () => {});
    p.push('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n');
    p.push('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":40,"total_tokens":140,"prompt_tokens_details":{"cached_tokens":20},"completion_tokens_details":{"reasoning_tokens":10}}}\n\n');
    p.push("data: [DONE]\n\n");
    p.end();
    check("解析 choices:[] 末尾 usage", p.usage(), { input: 100, output: 40, total: 140, cacheRead: 20, reasoning: 10 });

    // 分片传 usage：前一块给 prompt_tokens，后一块只给 completion_tokens，不能把 input 清零
    const ps = new ProviderParser("openai", () => {}, () => {});
    ps.push('data: {"choices":[],"usage":{"prompt_tokens":88}}\n\n');
    ps.push('data: {"choices":[],"usage":{"completion_tokens":22}}\n\n');
    ps.end();
    check("OpenAI 分片 usage 不丢失先到的 input", ps.usage(), { input: 88, output: 22, total: 110 });
}

console.log("2. Anthropic 覆盖语义（防重复相加）与缓存 token：");
{
    const p = new ProviderParser("anthropic", () => {}, () => {});
    p.push('event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":50,"cache_creation_input_tokens":100,"cache_read_input_tokens":200,"output_tokens":1}}}\n\n');
    p.push('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\n');
    p.push('event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":35}}\n\n');
    p.push('event: message_stop\ndata: {"type":"message_stop"}\n\n');
    p.end();
    // input = 50 + 100 + 200 = 350，output = 35（覆盖掉 1，不是 36！）
    check("Anthropic input 含缓存且 output 覆盖更新", p.usage(), {
        input: 350,
        output: 35,
        total: 385,
        cacheRead: 200,
        cacheWrite: 100,
    });
}

console.log("3. Gemini usageMetadata 与思考 token 防算重：");
{
    // 情况 A：totalTokenCount = prompt + candidates + thoughts（candidates 不含思考）
    const p1 = new ProviderParser("gemini", () => {}, () => {});
    p1.push('data: {"candidates":[{"content":{"parts":[{"text":"好"}]}}],"usageMetadata":{"promptTokenCount":80,"candidatesTokenCount":30,"thoughtsTokenCount":20,"totalTokenCount":130}}\n\n');
    p1.end();
    check("Gemini candidates 不含 thoughts 时自动合并", p1.usage(), { input: 80, output: 50, total: 130, reasoning: 20 });

    // 情况 B：totalTokenCount = prompt + candidates（candidates 已含思考）
    const p2 = new ProviderParser("gemini", () => {}, () => {});
    p2.push('data: {"usageMetadata":{"promptTokenCount":80,"candidatesTokenCount":50,"thoughtsTokenCount":20,"totalTokenCount":130}}\n\n');
    p2.end();
    check("Gemini candidates 已含 thoughts 时不重复相加", p2.usage(), { input: 80, output: 50, total: 130, reasoning: 20 });

    // 情况 C：先发中间块再发末尾块，后者覆盖前者
    const p3 = new ProviderParser("gemini", () => {}, () => {});
    p3.push('data: {"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}\n\n');
    p3.push('data: {"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":25,"totalTokenCount":35}}\n\n');
    p3.end();
    check("Gemini 多块覆盖不翻倍", p3.usage(), { input: 10, output: 25, total: 35 });
}

console.log("4. 生图 usage 解析与估算兜底：");
{
    const r1 = parseImageResponse({
        data: [{ b64_json: "AAAA" }],
        usage: { input_tokens: 45, output_tokens: 1050, total_tokens: 1095 },
    });
    check("生图接口返回 usage 被读取", r1.usage, { input: 45, output: 1050, total: 1095 });

    const r2 = parseImageResponse({ data: [{ url: "https://example.com/a.png" }] });
    check("生图接口无 usage 时返回 undefined", r2.usage, undefined);

    const estImg = estimateImageUsage("一只戴帽子的橘猫");
    check("生图估算兜底标记 estimated 且输出为 0", estImg.estimated === true && estImg.output === 0 && estImg.input > 0, true);
    check("聊天估算兜底含输入输出", estimateChatUsage("你好", "我在这里", "想一下").estimated, true);
    check("悬停提示含实测/估算文字", usageTooltip(estImg).includes("生图接口未返回用量"), true);
}

console.log("5. 工具循环多轮 token 累加：");
{
    let step = 0;
    const res = await runToolLoop({
        chat: async () => {
            step++;
            if (step === 1) {
                return {
                    content: "",
                    toolCalls: [{ id: "c1", name: "search", args: { q: "x" } }],
                    usage: { input: 100, output: 20, total: 120 },
                };
            }
            return {
                content: "完成",
                toolCalls: [],
                usage: { input: 200, output: 50, total: 250, estimated: true },
            };
        },
        messages: [{ role: "user", content: "搜一下" }],
        tools: [],
        execTool: async () => "结果",
        onText: () => {},
        onReasoning: () => {},
        maxRounds: 4,
    });
    check("两轮 usage 累加且保留 estimated 标记", res.usage, { input: 300, output: 70, total: 370, estimated: true });
    check("mergeUsage 空值安全", mergeUsage(undefined, { input: 1, output: 2, total: 3 }), { input: 1, output: 2, total: 3 });
}

console.log("6. sessions.ts 存档保留 usage 且变更可检测：");
{
    const a = [{ role: "assistant", content: "嗨", reasoning: "", usage: { input: 10, output: 20, total: 30 } }];
    const b = [{ role: "assistant", content: "嗨", reasoning: "", usage: { input: 10, output: 25, total: 35 } }];
    check("sameMessages 能识别 usage 差异", sameMessages(a, b), false);
    const restored = normalizeSessions([{ id: "s1", title: "测试", updatedAt: 1, messages: a }]);
    check("normalizeSessions 保留 usage", restored[0].messages[0].usage, { input: 10, output: 20, total: 30 });
    const dirty = normalizeSessions([{ id: "s2", title: "脏", updatedAt: 2, messages: [{ role: "assistant", content: "ok", reasoning: "", usage: { input: -5, output: "bad", total: 0 } }] }]);
    check("normalizeSessions 过滤无效 usage", dirty[0].messages[0].usage, undefined);
}

console.log("7. 账本脏数据清洗 + 日/周/月/年聚合 + 跨年全部总计 + 模型排行：");
{
    const dirtyStore = normalizeUsageStore({
        version: 1,
        days: {
            "2027-99-99": { "坏日期": { input: 1, output: 1, total: 2, requests: 1, estimatedCount: 0, imageCount: 0 } },
            "2025-02-10": { "中转A · gpt-4o": { input: -3, output: 20, total: 0, requests: 1, estimatedCount: 0, imageCount: 0 } },
        },
    });
    check("过滤非法日期并清洗负数", Object.keys(dirtyStore.days), ["2025-02-10"]);
    check("total 为 0 时按 input+output 补齐", dirtyStore.days["2025-02-10"]["中转A · gpt-4o"].total, 20);

    // 构造跨 3 年、超出近 14 天窗口的账本
    let store = emptyUsageStore();
    const k1 = makeModelKey("中转A", "deepseek-v3");
    const k2 = makeModelKey("中转B", "gpt-image-1");
    store = recordUsage(store, { dateKey: "2027-01-03", modelKey: k1, usage: { input: 100, output: 50, total: 150 } });
    store = recordUsage(store, { dateKey: "2027-01-02", modelKey: k2, usage: { input: 40, output: 0, total: 40, estimated: true }, isImage: true });
    // 2026-12-01 超出近 14 天、但在近 12 个月内
    store = recordUsage(store, { dateKey: "2026-12-01", modelKey: k1, usage: { input: 200, output: 100, total: 300 } });
    // 2024-05-01 超出近 14 天/8 周/12 月，但必须在 year 维度和 grandTotal 中统计到
    store = recordUsage(store, { dateKey: "2024-05-01", modelKey: k1, usage: { input: 500, output: 500, total: 1000 } });

    const now = new Date(2027, 0, 3, 12, 0, 0);
    const dayRep = buildUsageReport(store, "day", now);
    check("day 固定返回近 14 天", dayRep.rows.length, 14);
    check("day 第一行是今天", dayRep.rows[0].key, "2027-01-03");
    check("day 本表小计不含更早数据", dayRep.windowTotal.total, 190);
    check("day 更早记录单独统计", dayRep.olderTotal.total, 1300);
    check("day grandTotal 包含全部年份", dayRep.grandTotal.total, 1490);
    check("day grandTotal 含生图和估算次数", [dayRep.grandTotal.imageCount, dayRep.grandTotal.estimatedCount], [1, 1]);
    check("todayTotal 正确", dayRep.todayTotal.total, 150);

    const weekRep = buildUsageReport(store, "week", now);
    check("week 固定返回近 8 周", weekRep.rows.length, 8);
    // 2027-01-03 是周日，所在自然周为 2026-12-28 ~ 2027-01-03，所以 01-02 和 01-03 在同一周！
    check("week 本周含周六与周日", weekRep.rows[0].total, 190);

    const monthRep = buildUsageReport(store, "month", now);
    check("month 固定返回近 12 个月", monthRep.rows.length, 12);
    check("month 窗口小计含 2026-12 和 2027-01", monthRep.windowTotal.total, 490);
    check("month grandTotal 仍含 2024 年", monthRep.grandTotal.total, 1490);

    const yearRep = buildUsageReport(store, "year", now);
    check("year 包含所有有记录的年份及今年", yearRep.rows.map((r) => r.key), ["2027", "2026", "2024"]);
    check("year olderTotal 恒为 0", yearRep.olderTotal.total, 0);
    check("year grandTotal 等于所有年份相加", yearRep.grandTotal.total, 1490);

    check("模型排行按 total 降序", yearRep.modelsAll[0].modelKey, k1);
    check("模型排行全部合计 1490", yearRep.modelsAll[0].total + yearRep.modelsAll[1].total, 1490);
    check("当前窗口模型排行只算近 14 天", dayRep.modelsWindow[0].total + dayRep.modelsWindow[1].total, 190);
}

console.log("");
console.log(`结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
