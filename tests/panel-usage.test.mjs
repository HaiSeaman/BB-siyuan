/**
 * 面板级 Token 用量 UI 与行为验证：
 *   1. 顶栏「管理」右边、「设置」左边有「用量统计」柱状图图标按钮
 *   2. 聊天回复和图片回复底部右下角都能正确显示 入 / 出 / 总 三个数值（含估算 ~ 标记）
 *   3. 点开「用量统计」抽屉，支持 日/周/月/年 切换，有「总计」和「模型用量排行」
 *   4. 清空历史对话不会清掉 usageStore
 */
import { build } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { parseHTML } from "linkedom";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const outDir = join(root, ".test/panel-usage");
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

globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ code: 0, data: {}, msg: "" }),
    arrayBuffer: async () => new ArrayBuffer(0),
    headers: { get: () => "application/json" },
});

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

const m = await import(pathToFileURL(bundlePath).href + "?u=" + Date.now());
const flush = () => new Promise((r) => setTimeout(r, 30));

let savedUsage = null;
const host = document.createElement("div");
document.body.appendChild(host);

const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const initialUsage = {
    version: 1,
    days: {
        [todayKey]: {
            "中转A · deepseek-v3": { input: 1200, output: 300, total: 1500, requests: 2, estimatedCount: 0, imageCount: 0 },
        },
        "2024-06-15": {
            "中转B · gpt-4o": { input: 500, output: 500, total: 1000, requests: 1, estimatedCount: 1, imageCount: 0 },
        },
    },
};

const panel = new m.default({
    target: host,
    props: {
        initialSettings: {
            apis: [{ id: "a1", name: "中转A", protocol: "openai", baseURL: "http://x/v1", apiKey: "k", models: ["deepseek-v3"], picked: ["deepseek-v3"], model: "deepseek-v3" }],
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
        initialSessions: [
            {
                id: "s1",
                title: "演示对话",
                updatedAt: Date.now(),
                messages: [
                    { role: "user", content: "讲个笑话", reasoning: "" },
                    { role: "assistant", content: "从前有只橘猫", reasoning: "", usage: { input: 123, output: 456, total: 579 } },
                    { role: "user", content: "画只猫", reasoning: "" },
                    { role: "assistant", content: "", reasoning: "", images: [{ path: "", url: "https://example.com/cat.png", size: "1024 × 1024", prompt: "猫" }], usage: { input: 8, output: 0, total: 8, estimated: true, note: "生图接口未返回用量，仅按提示词粗估输入" } },
                ],
            },
        ],
        persistSessions: () => {},
        initialUsage,
        persistUsage: (s) => { savedUsage = s; },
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

console.log("1. 顶栏入口位置：");
{
    const buttons = $$(".top-actions .icon-btn");
    const labels = buttons.map((b) => (b.getAttribute("title") || b.textContent || "").trim());
    const idxTemplates = labels.findIndex((t) => t.includes("模板管理"));
    const idxStats = labels.findIndex((t) => t === "用量统计");
    const idxSettings = labels.findIndex((t) => t === "设置");
    ok("顶栏包含「用量统计」按钮", idxStats >= 0, JSON.stringify(labels));
    ok("「用量统计」在「管理」右边、「设置」左边", idxTemplates >= 0 && idxStats === idxTemplates + 1 && idxSettings === idxStats + 1, JSON.stringify(labels));
    ok("按钮是小柱状图 SVG 图标", !!buttons[idxStats]?.querySelector("svg"));
}

console.log("2. 消息卡片右下角 3 个数值：");
{
    // 打开历史会话
    click($$(".top-actions .icon-btn").find((b) => (b.textContent || "").includes("历史")));
    await flush();
    click($(".hist-main"));
    await flush();

    const usages = $$(".msg-usage").map((el) => (el.textContent || "").trim());
    ok("聊天消息右下角显示 入/出/总", usages.some((t) => t === "入 123 · 出 456 · 总 579"), JSON.stringify(usages));
    ok("生图消息右下角显示估算 ~入/出/总", usages.some((t) => t === "~入 8 · 出 0 · 总 8"), JSON.stringify(usages));
}

console.log("3. 「用量统计」抽屉详情页：");
{
    click($('button[aria-label="用量统计"]'));
    await flush();
    const drawerText = ($(".drawer")?.textContent || "").replace(/\s+/g, " ");
    ok("抽屉标题为「用量统计」", drawerText.includes("用量统计"));
    ok("显示全部累计总计 2,500", drawerText.includes("2,500"), drawerText.slice(0, 200));
    ok("含 日/周/月/年 切换按钮", $$('.seg button[role="tab"]').map((b) => b.textContent.trim()).join(",") === "日,周,月,年");
    ok("底部有模型用量排行", drawerText.includes("模型用量排行") && drawerText.includes("中转A · deepseek-v3") && drawerText.includes("中转B · gpt-4o"));

    // 切到「年」标签，确保 2024 年和今年都列出来
    const yearBtn = $$('.seg button[role="tab"]').find((b) => b.textContent.trim() === "年");
    click(yearBtn);
    await flush();
    const yearText = ($(".drawer")?.textContent || "").replace(/\s+/g, " ");
    ok("年维度包含 2024 年与全部总计 2,500", yearText.includes("2024 年") && yearText.includes("全部时间") && yearText.includes("2,500"));

    // 清空统计需二次确认
    click($(".clear-btn"));
    await flush();
    ok("点清空弹出内联二次确认", !!$(".confirm-box"));
    click($(".btn-no"));
    await flush();
    ok("点取消不清空", savedUsage === null);
}

console.log("4. 清空历史对话不影响统计账本：");
{
    click($$(".top-actions .icon-btn").find((b) => (b.textContent || "").includes("历史")));
    await flush();
    click($(".clear-hist"));
    await flush();
    click($(".confirm-hist-yes"));
    await flush();
    click($('button[aria-label="用量统计"]'));
    await flush();
    const txt = ($(".drawer")?.textContent || "").replace(/\s+/g, " ");
    ok("清空历史后统计依然是 2,500", txt.includes("2,500"), txt.slice(0, 200));
}

panel.$destroy();
console.log("");
console.log(`结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
