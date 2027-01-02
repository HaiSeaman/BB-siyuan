/**
 * 「关于」页与版本检查纯逻辑。
 *
 * 设计要点：
 *   1. 当前版本和署名统一来自 plugin.json，发版只需改一处，避免两头不一致。
 *   2. 检查更新可注入 fetcher（测试不碰真实网络；运行时走 net.ts 的 fetchOnce，避免跨域拦截）。
 *   3. 严格校验外部跳转 URL（只放行 http/https），杜绝异常协议跳转风险。
 */
import pluginMeta from "../plugin.json";

export const REPO_URL = "https://github.com/HaiSeaman/BB-siyuan";
export const RELEASES_PAGE_URL = `${REPO_URL}/releases`;
export const LATEST_RELEASE_API = "https://api.github.com/repos/HaiSeaman/BB-siyuan/releases/latest";

export const PLUGIN_INFO = {
    name: pluginMeta.displayName?.["zh-CN"] || pluginMeta.displayName?.default || "AI 对话",
    repoName: "BB-siyuan",
    author: "HaiSeaman",
    license: "MIT License",
    version: String(pluginMeta.version || "0.0.0").trim(),
    repoUrl: REPO_URL,
};

export interface UpdateCheckResult {
    /** update=有新版本；latest=已是最新；none=暂无公开发布版；error=检查失败 */
    status: "update" | "latest" | "none" | "error";
    currentVersion: string;
    latestVersion: string;
    releaseUrl: string;
    message: string;
    notes?: string;
}

export type UpdateFetcher = (
    url: string,
    opts: { method: string; headers: Record<string, string>; timeoutMs?: number }
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

/** 仅允许 http/https 的安全链接 */
export function safeHttpUrl(raw: unknown): string {
    const s = String(raw || "").trim();
    if (!s || /[\r\n\t]/.test(s)) return "";
    try {
        const u = new URL(s);
        if (u.protocol !== "https:" && u.protocol !== "http:") return "";
        return u.toString();
    } catch {
        return "";
    }
}

/** 去掉前导 v/V 和多余空白，方便统一展示 */
export function normalizeVersion(raw: unknown): string {
    return String(raw || "")
        .trim()
        .replace(/^[vV]/, "")
        .replace(/\+.*$/, "");
}

interface ParsedSemver {
    core: number[];
    pre: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
    const clean = normalizeVersion(raw);
    if (!clean) return null;
    const dash = clean.indexOf("-");
    const coreStr = dash === -1 ? clean : clean.slice(0, dash);
    const preStr = dash === -1 ? "" : clean.slice(dash + 1);
    const coreParts = coreStr.split(".");
    if (!coreParts.length || coreParts.some((p) => !/^\d+$/.test(p))) return null;
    const pre = preStr ? preStr.split(".").filter(Boolean) : [];
    return { core: coreParts.map(Number), pre };
}

/**
 * 比较两个版本号：
 *   返回 1 表示 a > b，-1 表示 a < b，0 表示相等，null 表示任一格式不合法。
 * 正确处理 1.10.0 > 1.2.0 与 1.6.0 > 1.6.0-beta.1。
 */
export function compareVersions(a: string, b: string): number | null {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa || !pb) return null;

    const len = Math.max(pa.core.length, pb.core.length);
    for (let i = 0; i < len; i++) {
        const x = pa.core[i] || 0;
        const y = pb.core[i] || 0;
        if (x > y) return 1;
        if (x < y) return -1;
    }

    // 主版本号相同：正式版 > 预发布版
    if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
    if (pa.pre.length === 0) return 1;
    if (pb.pre.length === 0) return -1;

    const preLen = Math.max(pa.pre.length, pb.pre.length);
    for (let i = 0; i < preLen; i++) {
        const sx = pa.pre[i];
        const sy = pb.pre[i];
        if (sx === undefined) return -1;
        if (sy === undefined) return 1;
        const nx = /^\d+$/.test(sx);
        const ny = /^\d+$/.test(sy);
        if (nx && ny) {
            const diff = Number(sx) - Number(sy);
            if (diff !== 0) return diff > 0 ? 1 : -1;
        } else if (nx !== ny) {
            // 按 SemVer 规范，纯数字标识优先级低于字符标识
            return nx ? -1 : 1;
        } else if (sx !== sy) {
            return sx > sy ? 1 : -1;
        }
    }
    return 0;
}

/** 从 Release 说明正文提取极短纯文本摘要（去常见 markdown 标记，防界面臃肿） */
function summarizeNotes(raw: unknown): string {
    const s = String(raw || "")
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((l) => l.replace(/^\s*[-*+]\s+/, "").replace(/[#>*_`]/g, "").trim())
        .filter(Boolean)
        .join(" · ");
    if (!s) return "";
    return s.length > 140 ? s.slice(0, 140) + "…" : s;
}

/** 检查 GitHub 最新正式版本 */
export async function checkForUpdates(
    currentVersion: string,
    fetcher: UpdateFetcher
): Promise<UpdateCheckResult> {
    const cur = normalizeVersion(currentVersion) || "0.0.0";
    let resp: { ok: boolean; status: number; text: () => Promise<string> };
    try {
        resp = await fetcher(LATEST_RELEASE_API, {
            method: "GET",
            headers: {
                Accept: "application/vnd.github+json",
                "User-Agent": `siyuan-plugin-ai-chat/${cur}`,
            },
            timeoutMs: 15000,
        });
    } catch (e: any) {
        const msg = String(e?.message || e || "网络请求失败");
        return {
            status: "error",
            currentVersion: cur,
            latestVersion: "",
            releaseUrl: "",
            message: /超时|timeout/i.test(msg)
                ? "检查更新超时，请确认网络能访问 GitHub 后重试。"
                : `检查更新失败：${msg}`,
        };
    }

    if (resp.status === 404) {
        return {
            status: "none",
            currentVersion: cur,
            latestVersion: "",
            releaseUrl: "",
            message: "暂没有新版本（仓库暂无公开发布的 Release）。",
        };
    }
    if (resp.status === 403 || resp.status === 429) {
        return {
            status: "error",
            currentVersion: cur,
            latestVersion: "",
            releaseUrl: "",
            message: "请求过于频繁或触发 GitHub 接口限流，请稍后再试。",
        };
    }
    if (!resp.ok) {
        return {
            status: "error",
            currentVersion: cur,
            latestVersion: "",
            releaseUrl: "",
            message: `检查更新失败（接口返回 HTTP ${resp.status}）。`,
        };
    }

    const text = await resp.text().catch(() => "");
    let json: any = null;
    try {
        json = JSON.parse(text);
    } catch {
        return {
            status: "error",
            currentVersion: cur,
            latestVersion: "",
            releaseUrl: "",
            message: "检查更新失败：接口返回的不是有效数据。",
        };
    }

    const tag = normalizeVersion(json?.tag_name || json?.name);
    const cmp = compareVersions(tag, cur);
    if (!tag || cmp === null) {
        return {
            status: "none",
            currentVersion: cur,
            latestVersion: "",
            releaseUrl: "",
            message: "暂没有新版本。",
        };
    }

    if (cmp > 0) {
        const safeUrl = safeHttpUrl(json?.html_url) || RELEASES_PAGE_URL;
        return {
            status: "update",
            currentVersion: cur,
            latestVersion: tag,
            releaseUrl: safeUrl,
            message: `发现新版本 v${tag}（当前 v${cur}）`,
            notes: summarizeNotes(json?.body),
        };
    }

    return {
        status: "latest",
        currentVersion: cur,
        latestVersion: tag,
        releaseUrl: "",
        message: `当前已是最新版本（v${cur}）`,
    };
}

/** 在系统默认浏览器中安全打开外部链接 */
export function openExternalUrl(rawUrl: string): boolean {
    const url = safeHttpUrl(rawUrl);
    if (!url) return false;
    try {
        const req = typeof window !== "undefined" ? (window as any).require : null;
        if (typeof req === "function") {
            try {
                const remote = req("@electron/remote");
                if (remote?.shell?.openExternal) {
                    void remote.shell.openExternal(url);
                    return true;
                }
            } catch {}
            try {
                const electron = req("electron");
                if (electron?.shell?.openExternal) {
                    void electron.shell.openExternal(url);
                    return true;
                }
            } catch {}
        }
    } catch {}
    try {
        if (typeof window !== "undefined" && typeof window.open === "function") {
            window.open(url, "_blank", "noopener,noreferrer");
            return true;
        }
    } catch {}
    return false;
}
