<script lang="ts">
    import {
        createTemplate,
        addTemplate,
        updateTemplate,
        removeTemplate,
        moveTemplate,
        findTemplate,
        type PromptTemplate,
    } from "../templates";
    import { VARS } from "../template";

    export let templates: PromptTemplate[];
    export let onChange: (next: PromptTemplate[]) => void;

    let editingId: string | null = null;
    let editName = "";
    let editContent = "";
    let formError = "";
    let confirmDeleteId: string | null = null;

    /** 本地镜像。父组件回传 props 有延迟，直接依赖 props 会读到旧值 */
    let list: PromptTemplate[] = templates;
    $: list = templates;

    function commit(next: PromptTemplate[]) {
        list = next;
        onChange(next);
    }

    function startNew() {
        confirmDeleteId = null;
        const t = createTemplate("新模板", "在这里写你的提示词。\n\n这是给 AI 的规则，每次对话都会带上它。");
        const next = addTemplate(list, t);
        commit(next);
        // 直接进编辑，必须是刚建好的那份，不能再去 props 里查
        editingId = t.id;
        editName = t.name;
        editContent = t.content;
        formError = "";
    }

    function startEdit(id: string) {
        confirmDeleteId = null;
        const t = findTemplate(list, id);
        if (!t) return;
        editingId = id;
        editName = t.name;
        editContent = t.content;
        formError = "";
    }

    function saveEdit() {
        if (!editingId) return;
        const name = editName.trim();
        if (!name) {
            formError = "模板名不能空";
            return;
        }
        if (!editContent.trim()) {
            formError = "模板正文不能空";
            return;
        }
        formError = "";
        commit(updateTemplate(list, editingId, { name, content: editContent }));
        editingId = null;
    }

    function cancelEdit() {
        editingId = null;
        formError = "";
    }

    function askDelete(id: string) {
        confirmDeleteId = id;
    }

    function doDelete() {
        if (!confirmDeleteId) return;
        commit(removeTemplate(list, confirmDeleteId));
        confirmDeleteId = null;
    }

    function insertVar(v: string) {
        editContent += `{{${v}}}`;
    }

    function move(id: string, delta: number) {
        commit(moveTemplate(list, id, delta));
    }
</script>

<div class="panel">
    {#if editingId}
        <div class="detail-head">
            <button class="back-btn" on:click={cancelEdit}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M10 3.5 5.5 8 10 12.5" />
                </svg>
                返回列表
            </button>
            <span class="detail-title">编辑模板</span>
        </div>

        <label class="field">
            <span>名称</span>
            <input bind:value={editName} placeholder="例如：日记复盘助手" />
        </label>

        <label class="field">
            <span>提示词正文</span>
            <textarea bind:value={editContent} rows="12" placeholder="写下希望 AI 遵循的规则（作为系统提示发送）"></textarea>
        </label>

        <div class="field">
            <span>插入变量</span>
            <div class="vars">
                {#each VARS as v}
                    <button class="var" type="button" on:click={() => insertVar(v)}>{"{{" + v + "}}"}</button>
                {/each}
            </div>
            <small>日期、时间、星期与当前文档标题会自动替换。</small>
        </div>

        {#if formError}
            <div class="warn">{formError}</div>
        {/if}
        <button class="primary" on:click={saveEdit}>保存</button>
    {:else}
        <div class="head">
            <span class="head-title">提示词模板（{list.length}）</span>
            <button class="add-btn" on:click={startNew}>+ 新建模板</button>
        </div>

        {#if list.length === 0}
            <div class="empty">还没有模板，点右上角新建一个。</div>
        {:else}
            <div class="list">
                {#each list as t, i (t.id)}
                    <div class="item">
                        <div class="item-main">
                            <div class="item-name">{t.name}</div>
                            <div class="item-preview">{t.content.slice(0, 72)}{t.content.length > 72 ? "…" : ""}</div>
                        </div>
                        {#if confirmDeleteId === t.id}
                            <div class="confirm-bar">
                                <span>确定删除「{t.name}」？</span>
                                <div class="confirm-btns">
                                    <button class="mini" on:click={() => (confirmDeleteId = null)}>取消</button>
                                    <button class="mini danger-fill" on:click={doDelete}>确认删除</button>
                                </div>
                            </div>
                        {:else}
                            <div class="item-ops">
                                <button class="mini icon" on:click={() => move(t.id, -1)} disabled={i === 0} title="上移" aria-label="上移">
                                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 9.5 8 6l3.5 3.5" /></svg>
                                </button>
                                <button class="mini icon" on:click={() => move(t.id, 1)} disabled={i === list.length - 1} title="下移" aria-label="下移">
                                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" /></svg>
                                </button>
                                <span class="grow"></span>
                                <button class="mini" on:click={() => startEdit(t.id)}>编辑</button>
                                <button class="mini danger" on:click={() => askDelete(t.id)}>删除</button>
                            </div>
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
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
    .add-btn {
        height: 28px;
        padding: 0 11px;
        border: 1px solid var(--ai-accent, var(--b3-theme-primary));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-accent-soft, transparent);
        color: var(--ai-accent, var(--b3-theme-primary));
        font-size: 12px;
        font-weight: 500;
        font-family: inherit;
        cursor: pointer;
    }
    .add-btn:hover {
        background: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-on-accent, var(--b3-theme-on-primary));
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
        margin-bottom: 14px;
    }
    .field > span {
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
        line-height: 1.6;
    }
    input {
        height: 34px;
        padding: 0 10px;
    }
    textarea {
        resize: vertical;
        min-height: 140px;
    }
    input:focus,
    textarea:focus {
        outline: none;
        border-color: var(--ai-accent, var(--b3-theme-primary));
    }
    small {
        display: block;
        margin-top: 6px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
        font-size: 11.5px;
        line-height: 1.5;
    }
    .vars {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }
    .var {
        padding: 4px 9px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-soft, var(--b3-theme-surface));
        color: var(--ai-ink, var(--b3-theme-on-background));
        cursor: pointer;
        font-size: 11.5px;
        font-family: var(--ai-mono, ui-monospace, monospace);
    }
    .var:hover {
        border-color: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-accent, var(--b3-theme-primary));
    }
    .empty {
        padding: 32px 12px;
        text-align: center;
        font-size: 12.5px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        border: 1px dashed var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
    }
    .list {
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        overflow: hidden;
    }
    .item {
        padding: 11px 12px;
        border-bottom: 1px solid var(--ai-line, var(--b3-border-color));
        background: var(--ai-bg, var(--b3-theme-background));
    }
    .item:last-child {
        border-bottom: none;
    }
    .item-name {
        font-size: 13px;
        font-weight: 600;
        margin-bottom: 4px;
    }
    .item-preview {
        font-size: 12px;
        line-height: 1.5;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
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
    .mini.icon {
        width: 26px;
        padding: 0;
    }
    .mini:disabled {
        opacity: 0.35;
        cursor: default;
    }
    .mini:hover:not(:disabled) {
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
    button.primary {
        width: 100%;
        height: 36px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-on-accent, var(--b3-theme-on-primary));
        font-size: 13px;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
    }
    button.primary:hover {
        filter: brightness(1.06);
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
</style>
