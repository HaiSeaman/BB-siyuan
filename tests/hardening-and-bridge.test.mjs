/**
 * 加固与思源桥接层测试：
 *   - image-store 路径穿越拦截
 *   - image buildMultipart 文件名转义 + imageFileName 随机后缀
 *   - settings flushSettings 立刻落盘
 *   - providers：Gemini 连续 user 合并 / off 省 thinkingConfig / URL 编码；
 *                OpenAI o3/gpt-5 max_completion_tokens；
 *                Vision 图片多模态载荷（三协议）；
 *                损坏工具参数返回 argsError 且 tool-loop 跳过执行
 *   - siyuan-bridge：标题清洗、插入光标/文档末尾兜底、存为新笔记、assets 上传并插入
 */
import { safeImageRel } from "../.test/image-store.js";
import { buildMultipart, imageFileName } from "../.test/image.js";
import { initSettings, updateSettings, flushSettings, snapshot } from "../.test/settings.js";
import { endpointFor, bodyFor, ProviderParser } from "../.test/providers.js";
import { runToolLoop } from "../.test/tool-loop.js";
import { normalizeSessions } from "../.test/sessions.js";
import {
    sanitizeDocTitle,
    insertIntoCurrentDoc,
    createDocFromMarkdown,
    uploadAssetAndInsert,
} from "../.test/siyuan-bridge.js";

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

console.log("路径穿越拦截：");
{
    ok("合法图片路径放行", safeImageRel("images/img-2026-1024x1024-ab12.png") === "images/img-2026-1024x1024-ab12.png");
    ok("拦截 .. 穿越", safeImageRel("images/../settings.json") === "");
    ok("拦截反斜杠穿越", safeImageRel("images\\a.png") === "");
    ok("拦截目录外路径", safeImageRel("conf/conf.json") === "");
    ok("sessions 清洗丢掉非法路径", normalizeSessions([{
        id: "s1",
        title: "t",
        updatedAt: 1,
        messages: [{ role: "assistant", content: "", reasoning: "", images: [{ path: "../secret.json", size: "1K", prompt: "x" }] }],
    }]).length === 0);
}

console.log("multipart 文件名转义与防撞名后缀：");
{
    const { body } = buildMultipart(
        [{ name: "image", file: { name: 'a"\r\nb.png', mime: "image/png", data: new Uint8Array([1, 2]) } }],
        "B"
    );
    const text = new TextDecoder().decode(body);
    ok("引号和换行已清洗", text.includes('filename="a___b.png"'), text);
    const d = new Date(2026, 10, 20, 21, 30, 45);
    ok("带随机后缀不破坏兼容", imageFileName(d, "1024x1024", 1, "image/png", "ab12") === "img-20261120-213045-1024x1024-ab12.png");
    ok("不传后缀保持原格式", imageFileName(d, "1024x1024", 1, "image/png") === "img-20261120-213045-1024x1024.png");
}

console.log("flushSettings 立刻落盘：");
{
    let saved = null;
    initSettings({ apis: [{ id: "a1", name: "A", protocol: "openai", baseURL: "http://a/v1", apiKey: "k", models: ["m1"], model: "m1" }], activeApiId: "a1" });
    updateSettings({ temperature: 1.2 }, (s) => { saved = s; });
    ok("防抖期间尚未立即写盘", saved === null);
    flushSettings();
    ok("flushSettings 立刻写入最新值", saved?.temperature === 1.2, JSON.stringify(saved?.temperature));
    ok("与 snapshot 一致", snapshot().temperature === 1.2);
}

console.log("多协议兼容与 Vision 多模态：");
{
    const gemUrl = endpointFor("gemini", "https://generativelanguage.googleapis.com", "models/gemini 2.5");
    ok("Gemini URL 对模型名编码", gemUrl.includes("models%2Fgemini%202.5"), gemUrl);

    const gemBody = bodyFor(
        "gemini",
        { baseURL: "", apiKey: "", model: "gemini-2.5-flash", temperature: 0.5, maxTokens: 1024, thinking: "off" },
        [
            { role: "user", content: "第一句" },
            { role: "user", content: "第二句", images: [{ mime: "image/png", dataBase64: "AAAA" }] },
        ]
    );
    ok("Gemini 合并连续 user 消息", gemBody.contents.length === 1, JSON.stringify(gemBody.contents.length));
    ok("Gemini off 不发 thinkingConfig", !gemBody.generationConfig.thinkingConfig);
    ok("Gemini Vision 带 inlineData", gemBody.contents[0].parts.some((p) => p.inlineData?.data === "AAAA"));

    const oaiBody = bodyFor(
        "openai",
        { baseURL: "", apiKey: "", model: "o3-mini", temperature: 0.5, maxTokens: 2048, thinking: "high" },
        [{ role: "user", content: "看图", images: [{ mime: "image/jpeg", dataBase64: "BBBB" }] }]
    );
    ok("OpenAI o3 使用 max_completion_tokens", oaiBody.max_completion_tokens === 2048 && oaiBody.max_tokens === undefined);
    ok("OpenAI Vision 带 image_url", oaiBody.messages[0].content.some((p) => p.type === "image_url" && p.image_url.url.startsWith("data:image/jpeg;base64,BBBB")));

    const antBody = bodyFor(
        "anthropic",
        { baseURL: "", apiKey: "", model: "claude-sonnet-4", temperature: 0.5, maxTokens: 4096, thinking: "off" },
        [{ role: "user", content: "看图", images: [{ mime: "image/png", dataBase64: "CCCC" }] }]
    );
    ok("Anthropic Vision 带 image base64 块", antBody.messages[0].content.some((p) => p.type === "image" && p.source?.data === "CCCC"));
}

console.log("损坏工具参数不静默执行：");
{
    const parser = new ProviderParser("openai", () => {}, () => {});
    parser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"delete_file","arguments":"{broken"}}]}}]}\n\n');
    parser.end();
    const calls = parser.toolCalls();
    ok("parser 标出 argsError", !!calls[0]?.argsError, JSON.stringify(calls));

    let executed = false;
    let fedBack = "";
    const res = await runToolLoop({
        maxRounds: 2,
        messages: [{ role: "user", content: "hi" }],
        tools: [],
        onText: () => {},
        onReasoning: () => {},
        execTool: async () => {
            executed = true;
            return "ok";
        },
        chat: async (msgs) => {
            const toolMsg = msgs.find((m) => m.role === "tool");
            if (toolMsg) {
                fedBack = toolMsg.content;
                return { content: "done", toolCalls: [] };
            }
            return { content: "", toolCalls: calls };
        },
    });
    ok("未真正执行坏参数工具", !executed);
    ok("把参数错误回灌给模型", /未执行/.test(fedBack), fedBack);
    ok("toolErrors 记录错误", res.toolErrors.length === 1);
}

console.log("思源桥接层：");
{
    ok("标题清洗非法字符", sanitizeDocTitle("a/b:c*d\nline2") === "a-b-c-d line2");
    ok("空标题回退默认名", sanitizeDocTitle("   ") === "AI 笔记");

    let cursorInserted = "";
    const rCursor = await insertIntoCurrentDoc("hello", {
        id: "doc1",
        title: "t",
        notebook: "nb1",
        protyle: { insert: (md) => { cursorInserted = md; } },
    });
    ok("有光标优先插入光标处", rCursor.ok && rCursor.where === "cursor" && cursorInserted === "hello");

    const calls = [];
    const fakeFetch = async (url, init) => {
        calls.push({ url, body: init.body });
        if (url === "/api/block/appendBlock") return { ok: true, status: 200, json: async () => ({ code: 0, data: {} }) };
        if (url === "/api/filetree/createDocWithMd") return { ok: true, status: 200, json: async () => ({ code: 0, data: "new-doc-id" }) };
        if (url === "/api/asset/upload") return { ok: true, status: 200, json: async () => ({ code: 0, data: { succMap: { "a.png": "assets/a-123.png" } } }) };
        return { ok: false, status: 404, json: async () => ({ code: -1, msg: "404" }) };
    };

    const rEnd = await insertIntoCurrentDoc("world", { id: "doc1", title: "t", notebook: "nb1", protyle: null }, fakeFetch);
    ok("无光标兜底 appendBlock", rEnd.ok && rEnd.where === "doc-end");

    const rDoc = await createDocFromMarkdown("周报/草稿", "# 内容", "nb1", fakeFetch);
    ok("存为新文档成功", rDoc.ok && rDoc.id === "new-doc-id" && rDoc.title === "周报-草稿");

    const rImg = await uploadAssetAndInsert(
        new Uint8Array([1, 2, 3]),
        "a.png",
        "image/png",
        "一只橘猫",
        { id: "doc1", title: "t", notebook: "nb1", protyle: null },
        fakeFetch
    );
    ok("图片上传 assets 并插入笔记", rImg.ok && rImg.assetPath === "assets/a-123.png");
    const appendCall = calls.filter((c) => c.url === "/api/block/appendBlock").pop();
    ok("插入的是思源资产 Markdown", appendCall && JSON.parse(appendCall.body).data === "![一只橘猫](assets/a-123.png)");
}

console.log("");
console.log(`结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
