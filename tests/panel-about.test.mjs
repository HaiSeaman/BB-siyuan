/**
 * 面板级「关于」详情页验证：
 *   1. 顶栏「设置」右边有「关于」小图标按钮（且不占用 .gear 类名）
 *   2. 打开后显示详细介绍、MIT 开源说明、署名 HaiSeaman
 *   3. 底部按钮顺序：项目地址 → 检查更新 → (有新版出现)更新 → 确认
 *   4. 检查到新版本时显示页面内提示框和「更新」按钮，点击打开最新版 URL
 *   5. 暂无新版本时隐藏「更新」按钮并提示「暂没有新版本」
 *   6. 点击右下角「确认」关闭抽屉
 */
import { build } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { parseHTML } from "linkedom";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const outDir = join(root, ".test/panel-about");
mkdirSync(outDir, { recursive: true });

let pass = 0;
let fail = 0;
function ok(name, cond, extra = "") {
    if (cond) {
        pass++;
        console.log("  OK   " + name);
    } else {
        fail++;
        console.log("  FAIL " + name + (extra ? "  → " + extra : ""));
    }
}

const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
globalThis.window = window;
globalThis.document = document;
Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
globalThis.HTMLElement = window.HTMLElement;
globalThis.Element = window.Element;
globalThis.Node = window.Node;
globalThis.CustomEvent = window.CustomEvent;
globalThis.Event = window.Event;
globalThis.getComputedStyle = window.getComputedStyle?.bind(window) || (() => ({}));
window.siyuan = { config: { system: { dataDir: "Z:\\siyuan" } }, zIndex: 10, storage: {} };
window.location = { origin: "" };
window.confirm = () => true;

const openedUrls = [];
window.open = (url) => {
    openedUrls.push(String(url));
    return null;
};

let mockReleaseMode = "update";
globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("api.github.com/repos/HaiSeaman/BB-siyuan/releases/latest")) {
        if (mockReleaseMode === "update") {
            return {
                ok: true,
                status: 200,
                text: async () =>
                    JSON.stringify({
                        tag_name: "v9.9.0",
                        html_url: "https://github.com/HaiSeaman/BB-siyuan/releases/tag/v9.9.0",
                        body: "测试新版本说明",
                    }),
                headers: new Headers({ "content-type": "application/json" }),
            };
        }
        return {
            ok: false,
            status: 404,
            text: async () => JSON.stringify({ message: "Not Found" }),
            headers: new Headers({ "content-type": "application/json" }),
        };
    }
    return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ code: 0, data: {}, msg: "" }),
        arrayBuffer: async () => new ArrayBuffer(0),
        headers: new Headers({ "content-type": "application/json" }),
    };
};

const bundlePath = join(outDir, "panel.bundle.mjs");
await build({
    configFile: false,
    root,
    logLevel: "error",
    build: {
        lib: { entry: join(root, "src/ui/ChatPanel.svelte"), formats: ["es"], fileName: () => "panel.bundle.mjs" },
        outDir,
        emptyOutDir: false,
        minify: false,
        cssCodeSplit: false,
        rollupOptions: { external: ["siyuan"] },
    },
    plugins: [svelte({ compilerOptions: { dev: false } })],
    resolve: { alias: { "@": join(root, "src") } },
});

const m = await import(pathToFileURL(bundlePath).href + "?a=" + Date.now());
const flush = () => new Promise((r) => setTimeout(r, 40));

const host = document.createElement("div");
document.body.appendChild(host);
const panel = new m.default({
    target: host,
    props: {
        initialSettings: {
            apis: [{ id: "a1", name: "A", protocol: "openai", baseURL: "http://x/v1", apiKey: "k", models: ["m1"], picked: ["m1"], model: "m1" }],
            activeApiId: "a1",
            imageModels: [],
            imageSize: "2K",
            imageRatio: "16:9",
            thinking: "off",
            temperature: 0.7,
            maxTokens: 2048,
            contextLimit: 32000,
            contextMessages: 6,
            maxToolRounds: 4,
            showReasoning: true,
        },
        persist: () => {},
        initialTemplates: [],
        persistTemplates: () => {},
        initialMcpServers: [],
        persistMcpServers: () => {},
        initialSessions: [],
        persistSessions: () => {},
        pluginName: "test-plugin",
    },
});

await flush();
const $ = (s) => host.querySelector(s);
const $$ = (s) => Array.from(host.querySelectorAll(s));
const click = (el) => {
    if (!el) throw new Error("元素不存在");
    el.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));
};

console.log("1. 顶栏入口位置与类名隔离：");
{
    const buttons = $$(".top-actions .icon-btn");
    const labels = buttons.map((b) => (b.getAttribute("title") || b.textContent || "").trim());
    const idxSettings = labels.indexOf("设置");
    const idxAbout = labels.indexOf("关于");
    ok("「关于」在「设置」紧右边", idxSettings >= 0 && idxAbout === idxSettings + 1, JSON.stringify(labels));
    ok("「关于」是小图标且不复用 .gear", !!buttons[idxAbout]?.querySelector("svg") && !buttons[idxAbout]?.classList.contains("gear"));
}

console.log("2. 打开「关于」详情页并检查文案与初始按钮：");
{
    click($('button[aria-label="关于"]'));
    await flush();
    const txt = ($(".drawer")?.textContent || "").replace(/\s+/g, " ");
    ok("标题是「关于」", txt.includes("关于"));
    ok("包含插件介绍、MIT 协议与署名 HaiSeaman", txt.includes("插件介绍") && txt.includes("MIT") && txt.includes("HaiSeaman"));

    const footBtns = $$(".about-footer .foot-btn").map((b) => b.textContent.trim());
    ok("初始底部按钮为 项目地址 / 检查更新 / 确认", footBtns.join(",") === "项目地址,检查更新,确认", JSON.stringify(footBtns));

    click($$(".about-footer .foot-btn").find((b) => b.textContent.trim() === "项目地址"));
    await flush();
    ok("点项目地址打开 GitHub 仓库", openedUrls[0] === "https://github.com/HaiSeaman/BB-siyuan", JSON.stringify(openedUrls));
}

console.log("3. 检查更新（有新版本）：");
{
    mockReleaseMode = "update";
    click($$(".about-footer .foot-btn").find((b) => b.textContent.trim() === "检查更新"));
    await flush();
    const boxTxt = ($(".update-box")?.textContent || "").trim();
    ok("显示发现新版本提示框", boxTxt.includes("发现新版本 v9.9.0"), boxTxt);

    const footBtns = $$(".about-footer .foot-btn").map((b) => b.textContent.trim());
    ok("有新版时按钮顺序为 项目地址 / 检查更新 / 更新 / 确认", footBtns.join(",") === "项目地址,检查更新,更新,确认", JSON.stringify(footBtns));

    click($$(".about-footer .foot-btn").find((b) => b.textContent.trim() === "更新"));
    await flush();
    ok("点更新跳转到最新 Release 页", openedUrls[1] === "https://github.com/HaiSeaman/BB-siyuan/releases/tag/v9.9.0", JSON.stringify(openedUrls));
}

console.log("4. 检查更新（暂没有新版本）：");
{
    mockReleaseMode = "none";
    click($$(".about-footer .foot-btn").find((b) => b.textContent.trim() === "检查更新"));
    await flush();
    const boxTxt = ($(".update-box")?.textContent || "").trim();
    ok("提示暂没有新版本", boxTxt.includes("暂没有新版本"), boxTxt);
    const footBtns = $$(".about-footer .foot-btn").map((b) => b.textContent.trim());
    ok("无新版时隐藏「更新」按钮", !footBtns.includes("更新"), JSON.stringify(footBtns));
}

console.log("5. 右下角「确认」关闭页面：");
{
    click($(".confirm-btn"));
    await flush();
    ok("点确认关闭关于抽屉", !$(".drawer"));
}

panel.$destroy();
console.log("");
console.log(`结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
