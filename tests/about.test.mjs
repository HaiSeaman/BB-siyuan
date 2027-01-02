/**
 * 「关于」页纯逻辑验证：
 *   1. 插件元信息（署名 HaiSeaman、MIT 协议、项目地址、版本号同步自 plugin.json）
 *   2. URL 安全过滤（拦掉 javascript: 等危险协议）
 *   3. SemVer 版本号比较（含多位数 1.10.0 > 1.2.0 与预发布版本）
 *   4. 检查更新各分支：有新版本 / 已是最新 / 404 暂无发布 / 403 限流 / 网络超时 / 坏 JSON
 */
import {
    PLUGIN_INFO,
    REPO_URL,
    RELEASES_PAGE_URL,
    safeHttpUrl,
    compareVersions,
    checkForUpdates,
} from "../.test/about.js";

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

console.log("1. 元信息与安全 URL：");
check("署名是 HaiSeaman", PLUGIN_INFO.author, "HaiSeaman");
check("开源协议是 MIT License", PLUGIN_INFO.license, "MIT License");
check("项目地址准确", PLUGIN_INFO.repoUrl, "https://github.com/HaiSeaman/BB-siyuan");
check("放行合法 https URL", safeHttpUrl(REPO_URL), REPO_URL + "");
check("拦截 javascript: 协议", safeHttpUrl("javascript:alert(1)"), "");
check("拦截含换行 URL", safeHttpUrl("https://a.com/\nfoo"), "");

console.log("2. 版本号比较：");
check("1.6.0 > 1.5.0", compareVersions("v1.6.0", "1.5.0"), 1);
check("1.10.0 > 1.2.0", compareVersions("1.10.0", "1.2.0"), 1);
check("1.5.0 == v1.5.0", compareVersions("1.5.0", "v1.5.0"), 0);
check("1.4.9 < 1.5.0", compareVersions("1.4.9", "1.5.0"), -1);
check("正式版 > 预发布版", compareVersions("1.6.0", "1.6.0-beta.1"), 1);
check("预发布 alpha < beta", compareVersions("1.6.0-alpha.1", "1.6.0-beta.1"), -1);
check("非法版本号返回 null", compareVersions("abc", "1.5.0"), null);

console.log("3. 检查更新各分支：");
{
    let capturedHeaders = null;
    const rUpdate = await checkForUpdates("1.5.0", async (_url, opts) => {
        capturedHeaders = opts.headers;
        return {
            ok: true,
            status: 200,
            text: async () =>
                JSON.stringify({
                    tag_name: "v1.6.0",
                    html_url: "https://github.com/HaiSeaman/BB-siyuan/releases/tag/v1.6.0",
                    body: "## 更新内容\n- 新增关于页",
                }),
        };
    });
    check("带上了 User-Agent 头", Boolean(capturedHeaders?.["User-Agent"]), true);
    check("检测到新版本 status", rUpdate.status, "update");
    check("返回新版本号", rUpdate.latestVersion, "1.6.0");
    check("返回更新链接", rUpdate.releaseUrl, "https://github.com/HaiSeaman/BB-siyuan/releases/tag/v1.6.0");
    check("摘要去掉 markdown 井号", rUpdate.notes.includes("##"), false);

    // 危险 html_url 回退到 releases 页
    const rBadUrl = await checkForUpdates("1.5.0", async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ tag_name: "v2.0.0", html_url: "javascript:alert(1)" }),
    }));
    check("恶意 html_url 安全回退", rBadUrl.releaseUrl, RELEASES_PAGE_URL);

    // 已是最新
    const rLatest = await checkForUpdates("1.5.0", async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ tag_name: "v1.5.0", html_url: RELEASES_PAGE_URL }),
    }));
    check("已是最新 status", rLatest.status, "latest");
    check("已是最新提示语", rLatest.message.includes("已是最新版本"), true);

    // 404 暂无发布
    const r404 = await checkForUpdates("1.5.0", async () => ({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ message: "Not Found" }),
    }));
    check("404 返回 none", r404.status, "none");
    check("404 提示暂没有新版本", r404.message.includes("暂没有新版本"), true);

    // 403 限流
    const r403 = await checkForUpdates("1.5.0", async () => ({
        ok: false,
        status: 403,
        text: async () => "rate limit",
    }));
    check("403 返回 error 并提示限流", r403.status === "error" && r403.message.includes("限流"), true);

    // 超时异常
    const rTimeout = await checkForUpdates("1.5.0", async () => {
        throw new Error("请求超时");
    });
    check("超时提示网络问题", rTimeout.status === "error" && rTimeout.message.includes("超时"), true);

    // 坏 JSON
    const rBadJson = await checkForUpdates("1.5.0", async () => ({
        ok: true,
        status: 200,
        text: async () => "<html>oops</html>",
    }));
    check("坏 JSON 返回 error", rBadJson.status, "error");
}

console.log("");
console.log(`结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
