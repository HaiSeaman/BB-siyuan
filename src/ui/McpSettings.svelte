<script lang="ts">
    import { createServer, type McpServer, type McpServerType } from "../mcp-manager";
    import type { ServerState } from "../mcp-connect";

    export let servers: McpServer[];
    export let states: ServerState[];
    export let canLaunchProcess: boolean;
    export let onChange: (next: McpServer[]) => void;
    export let onTest: () => Promise<void>;

    const TYPES: { value: McpServerType; label: string; hint: string }[] = [
        { value: "http", label: "HTTP", hint: "现在的 MCP 服务器大多是这种，填一个网址" },
        { value: "sse", label: "SSE（旧版）", hint: "老式服务器用这个，也是填网址" },
        { value: "stdio", label: "本地命令", hint: "在你电脑上启动一个程序，仅桌面版可用" },
    ];

    let editingId: string | null = null;
    let draft: McpServer | null = null;
    let headerText = "";
    let argsText = "";
    let envText = "";
    let formError = "";
    let confirmDeleteId: string | null = null;
    let testing = false;

    /**
     * 解析参数：按空格分，但引号里的整体算一个。
     * 否则 `C:\Program Files\x.js` 会被拆坏。
     */
    function parseArgs(text: string): string[] {
        const out: string[] = [];
        const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) !== null) {
            out.push(m[1] ?? m[2] ?? m[3]);
        }
        return out;
    }

    function startNew(type: McpServerType = "http") {
        confirmDeleteId = null;
        draft = createServer(
            { name: "", type, url: "", command: type === "stdio" ? "npx" : "", args: [] },
            () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
        );
        editingId = draft.id;
        headerText = "";
        argsText = "";
        envText = "";
        formError = "";
    }

    function startEdit(s: McpServer) {
        confirmDeleteId = null;
        draft = { ...s };
        editingId = s.id;
        headerText = Object.entries(s.headers || {})
            .map(([k, v]) => k + ": " + v)
            .join("\n");
        // 带空格或引号的参数还原回双引号包裹，否则下次保存会被空格劈碎
        argsText = (s.args || [])
            .map((a) => (/[\s"']/.test(a) || a === "" ? `"${a.replace(/"/g, "")}"` : a))
            .join(" ");
        envText = Object.entries(s.env || {})
            .map(([k, v]) => k + "=" + v)
            .join("\n");
        formError = "";
    }

    function parseHeaders(text: string): Record<string, string> {
        const out: Record<string, string> = {};
        for (const line of text.split("\n")) {
            const t = line.trim();
            if (!t) continue;
            const at = t.indexOf(":");
            if (at <= 0) continue;
            out[t.slice(0, at).trim()] = t.slice(at + 1).trim();
        }
        return out;
    }

    function parseEnv(text: string): Record<string, string> {
        const out: Record<string, string> = {};
        for (const line of text.split("\n")) {
            const t = line.trim();
            if (!t) continue;
            const at = t.indexOf("=");
            if (at <= 0) continue;
            out[t.slice(0, at).trim()] = t.slice(at + 1).trim();
        }
        return out;
    }

    function save() {
        if (!draft) return;
        const name = draft.name.trim();
        if (!name) {
            formError = "给这个服务器起个名字";
            return;
        }
        if ((draft.type === "http" || draft.type === "sse") && !draft.url.trim()) {
            formError = "HTTP / SSE 类型要填地址";
            return;
        }
        if (draft.type === "stdio" && !draft.command.trim()) {
            formError = "本地命令类型要填启动命令";
            return;
        }

        formError = "";
        const final: McpServer = {
            ...draft,
            name,
            url: draft.url.trim(),
            command: draft.command.trim(),
            headers: parseHeaders(headerText),
            args: argsText.trim() ? parseArgs(argsText) : [],
            env: parseEnv(envText),
        };

        const exists = servers.some((s) => s.id === final.id);
        onChange(exists ? servers.map((s) => (s.id === final.id ? final : s)) : [...servers, final]);
        editingId = null;
        draft = null;
    }

    function cancelEdit() {
        editingId = null;
        draft = null;
        formError = "";
    }

    function toggle(s: McpServer) {
        onChange(servers.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)));
    }

    function doDelete() {
        if (!confirmDeleteId) return;
        onChange(servers.filter((s) => s.id !== confirmDeleteId));
        confirmDeleteId = null;
    }

    async function testAll() {
        testing = true;
        try {
            await onTest();
        } finally {
            testing = false;
        }
    }
</script>

<div class="panel">
    {#if editingId && draft}
        <div class="detail-head">
            <button class="back-btn" on:click={cancelEdit}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M10 3.5 5.5 8 10 12.5" />
                </svg>
                返回列表
            </button>
            <span class="detail-title">配置服务器</span>
        </div>

        <div class="field">
            <span class="field-label">类型</span>
            <div class="seg">
                {#each TYPES as t}
                    <button
                        class:active={draft.type === t.value}
                        on:click={() => {
                            if (draft) draft.type = t.value;
                        }}
                        disabled={t.value === "stdio" && !canLaunchProcess}
                    >{t.label}</button>
                {/each}
            </div>
            <small>{TYPES.find((t) => t.value === draft?.type)?.hint}</small>
        </div>

        <label class="field">
            <span class="field-label">名称</span>
            <input bind:value={draft.name} placeholder="例如：时间、搜索" />
        </label>

        {#if draft.type === "http" || draft.type === "sse"}
            <label class="field">
                <span class="field-label">地址</span>
                <input bind:value={draft.url} placeholder="http://127.0.0.1:3000/mcp" />
            </label>
            <label class="field">
                <span class="field-label">请求头（每行一条：名称: 值）</span>
                <textarea bind:value={headerText} rows="3" placeholder="Authorization: Bearer xxx"></textarea>
            </label>
        {:else}
            <label class="field">
                <span class="field-label">启动命令</span>
                <input bind:value={draft.command} placeholder="npx" />
            </label>
            <label class="field">
                <span class="field-label">参数（用空格分隔，含空格请加引号）</span>
                <input bind:value={argsText} placeholder="-y @modelcontextprotocol/server-time" />
            </label>
            <label class="field">
                <span class="field-label">环境变量（每行一条：名称=值）</span>
                <textarea bind:value={envText} rows="3" placeholder="API_KEY=xxx"></textarea>
            </label>
            {#if !canLaunchProcess}
                <div class="warn">当前环境不能启动本地进程，请改用 HTTP 或 SSE 地址。</div>
            {/if}
        {/if}

        {#if formError}
            <div class="warn">{formError}</div>
        {/if}
        <button class="primary full" on:click={save}>保存</button>
    {:else}
        <div class="head">
            <span class="head-title">MCP 服务器（{servers.length}）</span>
            {#if servers.length}
                <button class="test-link" on:click={testAll} disabled={testing}>
                    {testing ? "连接中…" : "测试全部"}
                </button>
            {/if}
        </div>

        {#if servers.length === 0}
            <div class="empty">还没有配置服务器。接入后，其工具会自动交给 AI 使用。</div>
        {:else}
            <div class="list">
                {#each servers as s (s.id)}
                    {@const st = states.find((x) => x.id === s.id)}
                    <div class="item">
                        <div class="item-head">
                            <span class="dot {st?.status || 'idle'}" aria-hidden="true"></span>
                            <span class="item-name">{s.name}</span>
                            <span class="item-type">{s.type}</span>
                            <span class="grow"></span>
                            <span class="item-state" class:on={s.enabled}>{s.enabled ? "已启用" : "已停用"}</span>
                        </div>
                        <div class="item-url">{s.type === "stdio" ? s.command + " " + s.args.join(" ") : s.url}</div>

                        {#if st?.status === "ready" && st.tools.length}
                            <div class="tools">工具：{st.tools.map((t) => t.name).join("、")}</div>
                        {:else if st?.status === "error"}
                            <div class="err">{st.error}</div>
                        {/if}

                        {#if confirmDeleteId === s.id}
                            <div class="confirm-bar">
                                <span>确定删除「{s.name}」？</span>
                                <div class="confirm-btns">
                                    <button class="mini" on:click={() => (confirmDeleteId = null)}>取消</button>
                                    <button class="mini danger-fill" on:click={doDelete}>确认删除</button>
                                </div>
                            </div>
                        {:else}
                            <div class="item-ops">
                                <button class="mini" on:click={() => toggle(s)}>{s.enabled ? "停用" : "启用"}</button>
                                <button class="mini" on:click={() => startEdit(s)}>编辑</button>
                                <span class="grow"></span>
                                <button class="mini danger" on:click={() => (confirmDeleteId = s.id)}>删除</button>
                            </div>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}

        <div class="op-row">
            <button class="primary" on:click={() => startNew("http")}>+ 添加 HTTP</button>
            {#if canLaunchProcess}
                <button class="secondary" on:click={() => startNew("stdio")}>+ 添加本地命令</button>
            {/if}
        </div>
    {/if}
</div>

<style>
    .panel {
        padding: 14px;
        font-size: 13px;
        color: var(--ai-ink, var(--b3-theme-on-background));
        box-sizing: border-box;
    }
    .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
    }
    .head-title {
        font-size: 13px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }
    .test-link {
        height: 26px;
        padding: 0 10px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-accent, var(--b3-theme-primary));
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
    }
    .test-link:hover:not(:disabled) {
        border-color: var(--ai-accent, var(--b3-theme-primary));
        background: var(--ai-accent-soft, transparent);
    }
    .test-link:disabled {
        opacity: 0.55;
        cursor: default;
    }
    .detail-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-bottom: 12px;
        margin-bottom: 14px;
        border-bottom: 1px solid var(--ai-line, var(--b3-border-color));
    }
    .back-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 28px;
        padding: 0 8px 0 4px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12.5px;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
    }
    .back-btn:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
    }
    .detail-title {
        font-size: 12.5px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
    }
    .grow {
        flex: 1;
    }
    .field {
        display: block;
        margin-bottom: 13px;
    }
    .field-label {
        display: block;
        margin-bottom: 5px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        font-size: 12px;
        font-weight: 500;
    }
    input,
    textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 8px 10px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-bg, var(--b3-theme-background));
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12.5px;
        font-family: inherit;
        line-height: 1.55;
    }
    input {
        height: 34px;
        padding: 0 10px;
    }
    textarea {
        resize: vertical;
        font-family: var(--ai-mono, ui-monospace, monospace);
        font-size: 12px;
    }
    input:focus,
    textarea:focus {
        outline: none;
        border-color: var(--ai-accent, var(--b3-theme-primary));
    }
    small {
        display: block;
        margin-top: 5px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
        font-size: 11.5px;
        line-height: 1.5;
    }
    .seg {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 2px;
        padding: 2px;
        border-radius: var(--ai-r-md, 8px);
        background: var(--ai-soft, var(--b3-theme-surface));
    }
    .seg button {
        height: 28px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        cursor: pointer;
        font-size: 12px;
        font-family: inherit;
    }
    .seg button.active {
        background: var(--ai-bg, var(--b3-theme-background));
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-weight: 600;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .seg button:disabled {
        opacity: 0.4;
        cursor: default;
    }
    .warn {
        margin-bottom: 10px;
        padding: 7px 10px;
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
        font-size: 12px;
        line-height: 1.5;
        color: var(--ai-danger, var(--b3-theme-error));
    }
    .empty {
        padding: 30px 14px;
        margin-bottom: 12px;
        text-align: center;
        font-size: 12.5px;
        line-height: 1.6;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        border: 1px dashed var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
    }
    .list {
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        overflow: hidden;
        margin-bottom: 12px;
    }
    .item {
        padding: 11px 12px;
        border-bottom: 1px solid var(--ai-line, var(--b3-border-color));
        background: var(--ai-bg, var(--b3-theme-background));
    }
    .item:last-child {
        border-bottom: none;
    }
    .item-head {
        display: flex;
        align-items: center;
        gap: 7px;
        margin-bottom: 4px;
    }
    .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--ai-muted, var(--b3-border-color));
        opacity: 0.4;
        flex-shrink: 0;
    }
    .dot.ready {
        background: var(--ai-ok, #1f883d);
        opacity: 1;
    }
    .dot.error {
        background: var(--ai-danger, var(--b3-theme-error));
        opacity: 1;
    }
    .dot.connecting {
        background: var(--ai-accent, var(--b3-theme-primary));
        opacity: 0.85;
    }
    .item-name {
        font-size: 13px;
        font-weight: 600;
    }
    .item-type {
        padding: 1px 6px;
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-soft, var(--b3-theme-surface));
        color: var(--ai-muted, var(--b3-theme-on-surface));
        font-size: 11px;
        font-family: var(--ai-mono, ui-monospace, monospace);
    }
    .item-state {
        font-size: 11px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.7;
    }
    .item-state.on {
        color: var(--ai-ok, #1f883d);
        opacity: 1;
    }
    .item-url {
        font-size: 11.5px;
        font-family: var(--ai-mono, ui-monospace, monospace);
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
        word-break: break-all;
        margin-bottom: 6px;
    }
    .tools {
        font-size: 11.5px;
        line-height: 1.55;
        color: var(--ai-ink, var(--b3-theme-on-background));
        background: var(--ai-soft, var(--b3-theme-surface));
        padding: 5px 8px;
        border-radius: var(--ai-r-sm, 6px);
        margin-bottom: 8px;
    }
    .err {
        font-size: 11.5px;
        line-height: 1.55;
        color: var(--ai-danger, var(--b3-theme-error));
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
        padding: 5px 8px;
        border-radius: var(--ai-r-sm, 6px);
        margin-bottom: 8px;
        word-break: break-word;
    }
    .item-ops {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .mini {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 26px;
        padding: 0 9px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        cursor: pointer;
        font-size: 11.5px;
        font-family: inherit;
    }
    .mini:hover {
        border-color: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-accent, var(--b3-theme-primary));
    }
    .mini.danger {
        border-color: transparent;
    }
    .mini.danger:hover {
        border-color: transparent;
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
        color: var(--ai-danger, var(--b3-theme-error));
    }
    .mini.danger-fill {
        border-color: var(--ai-danger, var(--b3-theme-error));
        background: var(--ai-danger, var(--b3-theme-error));
        color: #fff;
    }
    .confirm-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 8px 10px;
        border: 1px solid var(--ai-danger, var(--b3-theme-error));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
        font-size: 12px;
    }
    .confirm-btns {
        display: flex;
        gap: 6px;
    }
    .op-row {
        display: flex;
        gap: 8px;
    }
    button.primary,
    button.secondary {
        flex: 1;
        height: 36px;
        border-radius: var(--ai-r-sm, 6px);
        font-size: 13px;
        font-weight: 500;
        font-family: inherit;
        cursor: pointer;
    }
    button.primary {
        border: none;
        background: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-on-accent, var(--b3-theme-on-primary));
        font-weight: 600;
    }
    button.primary:hover {
        filter: brightness(1.06);
    }
    button.primary.full {
        width: 100%;
    }
    button.secondary {
        background: transparent;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        color: var(--ai-ink, var(--b3-theme-on-background));
    }
    button.secondary:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
    }
</style>
