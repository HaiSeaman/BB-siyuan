/**
 * 思源笔记宿主桥接层：负责“把 AI 结果写回笔记”和“把当前文档/选区带进对话”。
 * 全部走思源官方前端编辑器对象或同源内核 API，桌面与手机都能用，不引第三方依赖。
 */

export interface ActiveDocInfo {
    id: string;
    title: string;
    notebook: string;
    protyle: any;
}

export interface KernelResult<T = any> {
    ok: boolean;
    data?: T;
    error?: string;
}

export function sanitizeDocTitle(raw: string): string {
    const clean = String(raw || "")
        .replace(/[\r\n]+/g, " ")
        .replace(/[\\/:*?"<>|]+/g, "-")
        .replace(/\s+/g, " ")
        .trim();
    if (!clean) return "AI 笔记";
    return clean.length > 40 ? clean.slice(0, 40) : clean;
}

async function callKernel<T = any>(
    url: string,
    payload: any,
    fetcher: typeof fetch = fetch
): Promise<KernelResult<T>> {
    try {
        const isForm = typeof FormData !== "undefined" && payload instanceof FormData;
        const resp = await fetcher(url, {
            method: "POST",
            headers: isForm ? undefined : { "Content-Type": "application/json" },
            body: isForm ? payload : JSON.stringify(payload),
        });
        if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
        const json: any = await resp.json().catch(() => null);
        if (!json || typeof json !== "object") return { ok: false, error: "内核返回格式无法识别" };
        if (json.code !== 0) return { ok: false, error: String(json.msg || `code ${json.code}`) };
        return { ok: true, data: json.data as T };
    } catch (e: any) {
        return { ok: false, error: String(e?.message || e) };
    }
}

export function activeDocInfo(): ActiveDocInfo | null {
    try {
        const editor = (window as any).siyuan?.getActiveEditor?.();
        const protyle = editor?.protyle;
        const block = protyle?.block;
        const title =
            protyle?.title?.editElement?.textContent?.trim() ||
            (document.querySelector(".protyle-title__input") as HTMLElement | null)?.textContent?.trim() ||
            "";
        const id =
            String(block?.rootID || block?.id || "").trim() ||
            String((document.querySelector(".protyle-wysiwyg") as HTMLElement | null)?.getAttribute("data-doc-id") || "").trim() ||
            String((document.querySelector(".protyle-title") as HTMLElement | null)?.getAttribute("data-node-id") || "").trim();
        const notebook = String(protyle?.notebookId || "").trim();
        if (id || title) return { id, title, notebook, protyle: protyle || null };
    } catch {}
    try {
        const titleEl = document.querySelector(".protyle-title") as HTMLElement | null;
        const inputEl = document.querySelector(".protyle-title__input") as HTMLElement | null;
        const id = titleEl?.getAttribute("data-node-id") || "";
        const title = inputEl?.textContent?.trim() || "";
        if (id || title) return { id, title, notebook: "", protyle: null };
    } catch {}
    return null;
}

/** 仅提取当前思源编辑区（.protyle-wysiwyg）内的选中文本，避免把对话面板里的字误带进去 */
export function selectedNoteText(): string {
    try {
        const sel = window.getSelection?.();
        const text = sel?.toString()?.trim() || "";
        if (!text) return "";
        const anchor = sel?.anchorNode as Node | null;
        const el = anchor?.nodeType === 1 ? (anchor as Element) : anchor?.parentElement;
        if (el && el.closest?.(".protyle-wysiwyg")) return text;
    } catch {}
    return "";
}

export async function readCurrentDocMarkdown(
    docId?: string,
    fetcher: typeof fetch = fetch
): Promise<KernelResult<string>> {
    const id = docId || activeDocInfo()?.id || "";
    if (!id) return { ok: false, error: "当前没有打开的思源文档" };
    const r = await callKernel<{ content?: string }>("/api/export/exportMdContent", { id }, fetcher);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, data: String(r.data?.content || "") };
}

export async function insertIntoCurrentDoc(
    markdown: string,
    docInfo: ActiveDocInfo | null = activeDocInfo(),
    fetcher: typeof fetch = fetch
): Promise<{ ok: boolean; where?: "cursor" | "doc-end"; error?: string }> {
    const md = String(markdown || "");
    if (!md.trim()) return { ok: false, error: "没有可插入的内容" };

    // 桌面/有激活光标时优先插到当前光标位置
    const protyle = docInfo?.protyle;
    if (protyle && typeof protyle.insert === "function") {
        try {
            protyle.insert(md, false, true);
            return { ok: true, where: "cursor" };
        } catch {}
    }

    const parentID = docInfo?.id || "";
    if (!parentID) return { ok: false, error: "没找到当前打开的笔记，请先点开一篇文档" };
    const r = await callKernel("/api/block/appendBlock", { dataType: "markdown", data: md, parentID }, fetcher);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, where: "doc-end" };
}

export async function createDocFromMarkdown(
    rawTitle: string,
    markdown: string,
    preferredNotebook = "",
    fetcher: typeof fetch = fetch
): Promise<{ ok: boolean; id?: string; title?: string; error?: string }> {
    const md = String(markdown || "");
    if (!md.trim()) return { ok: false, error: "没有可保存的内容" };

    let notebook = preferredNotebook || activeDocInfo()?.notebook || "";
    if (!notebook) {
        const list = await callKernel<{ notebooks?: { id: string; closed?: boolean }[] }>(
            "/api/notebook/lsNotebooks",
            {},
            fetcher
        );
        if (!list.ok) return { ok: false, error: list.error || "获取笔记本列表失败" };
        const open = (list.data?.notebooks || []).find((n) => !n.closed);
        notebook = open?.id || "";
    }
    if (!notebook) return { ok: false, error: "没有打开的笔记本，请先打开一个笔记本" };

    const title = sanitizeDocTitle(rawTitle);
    const r = await callKernel<string>(
        "/api/filetree/createDocWithMd",
        { notebook, path: "/" + title, markdown: md },
        fetcher
    );
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, id: typeof r.data === "string" ? r.data : undefined, title };
}

export async function uploadAssetAndInsert(
    bytes: Uint8Array,
    fileName: string,
    mime: string,
    alt = "AI 图片",
    docInfo: ActiveDocInfo | null = activeDocInfo(),
    fetcher: typeof fetch = fetch
): Promise<{ ok: boolean; assetPath?: string; where?: "cursor" | "doc-end"; error?: string }> {
    if (!bytes?.length) return { ok: false, error: "图片数据为空" };
    if (!docInfo?.id && typeof docInfo?.protyle?.insert !== "function") {
        return { ok: false, error: "没找到当前打开的笔记，请先点开一篇文档" };
    }

    const safeName = String(fileName || "ai-image.png").replace(/[^A-Za-z0-9._-]+/g, "_");
    const fd = new FormData();
    fd.append("assetsDirPath", "/assets/");
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    fd.append("file[]", new Blob([copy], { type: mime || "image/png" }), safeName);

    const up = await callKernel<{ succMap?: Record<string, string> }>("/api/asset/upload", fd, fetcher);
    if (!up.ok) return { ok: false, error: "上传图片到思源失败：" + up.error };
    const map = up.data?.succMap || {};
    const assetPath = map[safeName] || Object.values(map)[0] || "";
    if (!assetPath) return { ok: false, error: "上传成功但未返回资源路径" };

    const cleanAlt = String(alt || "AI 图片").replace(/[\[\]\r\n]+/g, " ").trim().slice(0, 60) || "AI 图片";
    const inserted = await insertIntoCurrentDoc(`![${cleanAlt}](${assetPath})`, docInfo, fetcher);
    if (!inserted.ok) return { ok: false, assetPath, error: inserted.error };
    return { ok: true, assetPath, where: inserted.where };
}
