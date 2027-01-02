<script lang="ts">
    import { onDestroy, tick } from "svelte";
    import { fetchOnce } from "../net";
    import {
        PLUGIN_INFO,
        checkForUpdates,
        openExternalUrl,
        type UpdateCheckResult,
    } from "../about";

    export let onClose: () => void;

    let checking = false;
    let result: UpdateCheckResult | null = null;
    let linkTip = "";
    let scrollEl: HTMLDivElement | null = null;
    let alive = true;
    onDestroy(() => {
        alive = false;
    });

    async function handleCheck() {
        if (checking) return;
        checking = true;
        linkTip = "";
        result = null;
        try {
            const next = await checkForUpdates(PLUGIN_INFO.version, fetchOnce);
            if (!alive) return;
            result = next;
        } finally {
            if (alive) {
                checking = false;
                void tick().then(() => {
                    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
                });
            }
        }
    }

    function openLink(url: string, label: string) {
        const ok = openExternalUrl(url);
        linkTip = ok ? "" : `当前环境无法自动打开${label}，请手动访问：${url}`;
    }
</script>

<div class="about-panel">
    <div class="about-scroll" bind:this={scrollEl}>
        <!-- 顶部品牌信息 -->
        <section class="brand-card">
            <div class="brand-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z" />
                </svg>
            </div>
            <div class="brand-text">
                <div class="brand-title">
                    <span>{PLUGIN_INFO.name}</span>
                    <span class="ver-pill">v{PLUGIN_INFO.version}</span>
                </div>
                <div class="brand-sub">{PLUGIN_INFO.repoName} · 思源笔记提示词驱动 AI 生成面板</div>
            </div>
        </section>

        <!-- 插件详细介绍 -->
        <section class="info-card">
            <div class="sec-title">插件介绍</div>
            <p class="desc">
                为思源笔记打造的轻量 AI 助手面板：选好提示词模板、写下要求，就能看到回答逐字出现，并支持一键插入当前笔记或存为新文档；同时内置生图与看图对话能力，桌面端与手机端都能使用。
            </p>
            <ul class="features">
                <li><strong>多套 API 与模型切换</strong>：兼容 OpenAI、Claude 原生与 Gemini 原生协议，支持拉取与勾选常用模型。</li>
                <li><strong>提示词模板与一键写回</strong>：自定义系统提示词规则；只有主动点击或确认时才修改笔记，不静默改动正文。</li>
                <li><strong>对话 / 生图双模式</strong>：支持 1K–4K+ 多种比例文生图、参考图生图、提示词优化与看图对话。</li>
                <li><strong>MCP 工具接入</strong>：支持 HTTP、SSE 与本地命令行连接，写操作工具执行前提供内联确认。</li>
                <li><strong>Token 用量统计与数据安全</strong>：每条回复右下角展示入/出/总 token，独立账本按日/周/月/年及模型汇总；数据保存在思源工作空间，默认随思源 S3 / WebDAV 同步加密保存。</li>
            </ul>
        </section>

        <!-- 开源说明与署名 -->
        <section class="info-card">
            <div class="sec-title">开源与署名</div>
            <dl class="meta-list">
                <div class="meta-row">
                    <dt>作者署名</dt>
                    <dd class="strong">{PLUGIN_INFO.author}</dd>
                </div>
                <div class="meta-row">
                    <dt>开源协议</dt>
                    <dd>MIT License（开源）</dd>
                </div>
                <div class="meta-row">
                    <dt>当前版本</dt>
                    <dd class="mono">v{PLUGIN_INFO.version}</dd>
                </div>
                <div class="meta-row">
                    <dt>项目仓库</dt>
                    <dd class="mono wrap-url">{PLUGIN_INFO.repoUrl}</dd>
                </div>
            </dl>
            <p class="license-note">
                本项目基于 <strong>MIT 协议</strong>开源：欢迎自由使用、学习、修改与分享，请在分发时保留原作者署名 <strong>{PLUGIN_INFO.author}</strong> 与许可声明。软件按“原样”提供，作者不对使用过程中产生的间接损失承担责任。
            </p>
        </section>

        <!-- 页面内醒目检查结果提示框 -->
        {#if checking}
            <div class="update-box checking" role="status">
                正在连接 GitHub 检查最新版本…
            </div>
        {:else if result}
            <div class="update-box {result.status}" role="status">
                <div class="update-title">{result.message}</div>
                {#if result.notes}
                    <div class="update-notes">{result.notes}</div>
                {/if}
            </div>
        {/if}

        {#if linkTip}
            <div class="update-box error" role="alert">{linkTip}</div>
        {/if}
    </div>

    <!-- 底部固定操作栏：项目地址 | 检查更新 | (有新版时)更新      确认 -->
    <div class="about-footer">
        <div class="foot-left">
            <button
                type="button"
                class="foot-btn"
                on:click={() => openLink(PLUGIN_INFO.repoUrl, "项目地址")}
                title={PLUGIN_INFO.repoUrl}
            >
                项目地址
            </button>
            <button
                type="button"
                class="foot-btn"
                disabled={checking}
                on:click={handleCheck}
            >
                {checking ? "检查中…" : "检查更新"}
            </button>
            {#if result && result.status === "update" && result.releaseUrl}
                <button
                    type="button"
                    class="foot-btn update-btn"
                    on:click={() => openLink(result?.releaseUrl || "", "更新页面")}
                    title="打开最新版本发布页"
                >
                    更新
                </button>
            {/if}
        </div>
        <button type="button" class="foot-btn confirm-btn" on:click={onClose}>
            确认
        </button>
    </div>
</div>

<style>
    .about-panel {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        background: var(--ai-bg);
    }
    .about-scroll {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .brand-card {
        display: flex;
        align-items: center;
        gap: 11px;
        padding: 12px 13px;
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-lg);
        background: var(--ai-soft);
    }
    .brand-icon {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--ai-accent-soft);
        color: var(--ai-accent);
        flex-shrink: 0;
    }
    .brand-text {
        min-width: 0;
        flex: 1;
    }
    .brand-title {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 15px;
        font-weight: 700;
        color: var(--ai-ink);
    }
    .ver-pill {
        padding: 1px 7px;
        border-radius: var(--ai-r-pill);
        background: var(--ai-bg);
        border: 1px solid var(--ai-line);
        color: var(--ai-accent);
        font-size: 11px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }
    .brand-sub {
        margin-top: 3px;
        font-size: 11.5px;
        color: var(--ai-muted);
        line-height: 1.4;
    }

    .info-card {
        padding: 11px 12px;
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-lg);
        background: var(--ai-bg);
    }
    .sec-title {
        font-size: 12px;
        font-weight: 600;
        color: var(--ai-ink);
        margin-bottom: 7px;
    }
    .desc {
        margin: 0 0 8px;
        font-size: 12px;
        line-height: 1.6;
        color: var(--ai-ink);
    }
    .features {
        margin: 0;
        padding-left: 16px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 11.5px;
        line-height: 1.55;
        color: var(--ai-muted);
    }
    .features strong {
        color: var(--ai-ink);
        font-weight: 600;
    }

    .meta-list {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .meta-row {
        display: flex;
        align-items: baseline;
        gap: 10px;
        font-size: 12px;
        line-height: 1.45;
    }
    .meta-row dt {
        width: 60px;
        flex-shrink: 0;
        color: var(--ai-muted);
    }
    .meta-row dd {
        margin: 0;
        min-width: 0;
        color: var(--ai-ink);
    }
    .meta-row dd.strong {
        font-weight: 700;
        color: var(--ai-accent);
    }
    .meta-row dd.mono {
        font-family: var(--ai-mono);
        font-size: 11px;
    }
    .wrap-url {
        word-break: break-all;
    }
    .license-note {
        margin: 9px 0 0;
        padding-top: 8px;
        border-top: 1px solid var(--ai-line);
        font-size: 11px;
        line-height: 1.55;
        color: var(--ai-muted);
    }
    .license-note strong {
        color: var(--ai-ink);
        font-weight: 600;
    }

    .update-box {
        padding: 9px 11px;
        border-radius: var(--ai-r-md);
        border: 1px solid var(--ai-line);
        background: var(--ai-soft);
        font-size: 12px;
        line-height: 1.5;
        color: var(--ai-ink);
        word-break: break-word;
    }
    .update-box.update {
        border-color: var(--ai-accent);
        background: var(--ai-accent-soft);
        color: var(--ai-ink);
    }
    .update-box.latest {
        border-color: var(--ai-ok);
        color: var(--ai-ok);
        background: rgba(31, 136, 61, 0.08);
    }
    :global([data-theme-mode="dark"]) .update-box.latest {
        background: rgba(87, 171, 90, 0.14);
    }
    .update-box.error {
        border-color: var(--ai-danger);
        background: var(--ai-danger-soft);
        color: var(--ai-danger);
    }
    .update-title {
        font-weight: 600;
    }
    .update-notes {
        margin-top: 4px;
        font-size: 11px;
        line-height: 1.5;
        color: var(--ai-muted);
    }

    .about-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 10px 12px;
        border-top: 1px solid var(--ai-line);
        background: var(--ai-bg);
        flex-shrink: 0;
    }
    .foot-left {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
    }
    .foot-btn {
        height: 30px;
        padding: 0 11px;
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-sm);
        background: var(--ai-bg);
        color: var(--ai-ink);
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        white-space: nowrap;
    }
    .foot-btn:hover:not(:disabled) {
        border-color: var(--ai-accent);
        color: var(--ai-accent);
    }
    .foot-btn:disabled {
        opacity: 0.55;
        cursor: default;
    }
    .foot-btn.update-btn {
        border-color: var(--ai-ok);
        background: var(--ai-ok);
        color: #fff;
        font-weight: 600;
    }
    .foot-btn.update-btn:hover {
        filter: brightness(1.06);
        color: #fff;
    }
    .foot-btn.confirm-btn {
        margin-left: auto;
        border-color: var(--ai-accent);
        background: var(--ai-accent);
        color: var(--ai-on-accent);
        font-weight: 600;
        padding: 0 14px;
    }
    .foot-btn.confirm-btn:hover {
        filter: brightness(1.06);
        color: var(--ai-on-accent);
    }
</style>
