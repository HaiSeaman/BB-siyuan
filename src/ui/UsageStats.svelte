<script lang="ts">
    import {
        buildUsageReport,
        formatNum,
        type UsagePeriod,
        type UsageStore,
    } from "../usage";

    export let store: UsageStore;
    export let onClear: () => void;

    let period: UsagePeriod = "day";
    let modelScope: "all" | "window" = "all";
    let confirmClear = false;

    const PERIODS: { id: UsagePeriod; label: string; title: string }[] = [
        { id: "day", label: "日", title: "近 14 天明细" },
        { id: "week", label: "周", title: "近 8 周明细（周一至周日）" },
        { id: "month", label: "月", title: "近 12 个月明细" },
        { id: "year", label: "年", title: "全部年份明细" },
    ];

    $: report = buildUsageReport(store, period);
    $: currentMeta = PERIODS.find((p) => p.id === period) || PERIODS[0];
    $: maxRowTotal = Math.max(1, ...report.rows.map((r) => r.total));
    $: hasOlder = report.olderTotal.total > 0 || report.olderTotal.requests > 0;
    $: modelRows = modelScope === "all" ? report.modelsAll : report.modelsWindow;
    $: hasAny = report.grandTotal.total > 0 || report.grandTotal.requests > 0;

    function pct(part: number, whole: number): string {
        if (whole <= 0 || part <= 0) return "0%";
        return `${Math.min(100, (part / whole) * 100).toFixed(2)}%`;
    }

    function doClear() {
        confirmClear = false;
        onClear();
    }
</script>

<div class="stats-panel">
    <!-- 顶部时间维度切换 -->
    <div class="seg" role="tablist" aria-label="统计时间维度">
        {#each PERIODS as p}
            <button
                type="button"
                role="tab"
                aria-selected={period === p.id}
                class:active={period === p.id}
                on:click={() => (period = p.id)}
            >
                {p.label}
            </button>
        {/each}
    </div>

    <!-- 历史全部总计卡片：打开第一眼就能看清所有时间的累计总量 -->
    <section class="hero-card" aria-label="历史全部总计">
        <div class="hero-head">
            <span class="hero-label">全部累计总计（所有有记录的时间）</span>
            {#if report.grandTotal.estimatedCount > 0}
                <span class="est-badge" title="有 {report.grandTotal.estimatedCount} 次请求未返回真实用量，已按字数粗略估算">
                    含 {report.grandTotal.estimatedCount} 次估算 ~
                </span>
            {/if}
        </div>
        <div class="hero-total">{formatNum(report.grandTotal.total)}</div>
        <div class="hero-sub">
            共 {formatNum(report.grandTotal.requests)} 次请求 · 今日 {formatNum(report.todayTotal.total)}
            {#if report.grandTotal.imageCount > 0} · 含生图 {formatNum(report.grandTotal.imageCount)} 次{/if}
        </div>
        <div class="hero-grid">
            <div class="mini-kpi">
                <span class="kpi-name"><i class="dot in"></i>输入</span>
                <strong class="kpi-val">{formatNum(report.grandTotal.input)}</strong>
            </div>
            <div class="mini-kpi">
                <span class="kpi-name"><i class="dot out"></i>输出</span>
                <strong class="kpi-val">{formatNum(report.grandTotal.output)}</strong>
            </div>
        </div>
        {#if report.grandTotal.total > 0}
            <div class="ratio-bar" aria-hidden="true">
                <span class="seg-in" style="width: {pct(report.grandTotal.input, report.grandTotal.total)}"></span>
                <span class="seg-out" style="width: {pct(report.grandTotal.output, report.grandTotal.total)}"></span>
            </div>
        {/if}
    </section>

    {#if !hasAny}
        <div class="empty-box">
            还没有 token 统计记录。<br />
            发一条对话、优化提示词或画一张图后，这里会自动累计记账。
        </div>
    {/if}

    <!-- 时间维度明细表 -->
    <section class="card">
        <div class="sec-head">
            <span class="sec-title">{currentMeta.title}</span>
            <span class="sec-tip"><i class="dot in"></i>入 <i class="dot out"></i>出</span>
        </div>
        <div class="table-wrap">
            <table class="usage-table">
                <thead>
                    <tr>
                        <th class="col-date">周期</th>
                        <th class="col-num">输入</th>
                        <th class="col-num">输出</th>
                        <th class="col-num">总计</th>
                        <th class="col-req">次</th>
                    </tr>
                </thead>
                <tbody>
                    {#each report.rows as row}
                        <tr class:zero={row.total === 0 && row.requests === 0} class:current={row.isCurrent}>
                            <td class="col-date">
                                <div class="date-top">
                                    <span class="date-text">{row.label}</span>
                                    {#if row.subLabel}<span class="tag">{row.subLabel}</span>{/if}
                                    {#if row.estimatedCount > 0}<span class="tilde" title="该周期含 {row.estimatedCount} 次估算兜底">~</span>{/if}
                                </div>
                                <div class="row-bar" aria-hidden="true">
                                    {#if row.total > 0}
                                        <span
                                            class="rb-in"
                                            style="width: {pct(row.input, maxRowTotal)}"
                                        ></span><span
                                            class="rb-out"
                                            style="width: {pct(row.output, maxRowTotal)}"
                                        ></span>
                                    {/if}
                                </div>
                            </td>
                            <td class="col-num">{formatNum(row.input)}</td>
                            <td class="col-num">{formatNum(row.output)}</td>
                            <td class="col-num strong">{formatNum(row.total)}</td>
                            <td class="col-req">{formatNum(row.requests)}</td>
                        </tr>
                    {/each}
                </tbody>
                <tfoot>
                    {#if hasOlder}
                        <tr class="subtotal-row">
                            <td class="col-date">本表小计</td>
                            <td class="col-num">{formatNum(report.windowTotal.input)}</td>
                            <td class="col-num">{formatNum(report.windowTotal.output)}</td>
                            <td class="col-num strong">{formatNum(report.windowTotal.total)}</td>
                            <td class="col-req">{formatNum(report.windowTotal.requests)}</td>
                        </tr>
                        <tr class="older-row">
                            <td class="col-date">窗口外记录</td>
                            <td class="col-num">{formatNum(report.olderTotal.input)}</td>
                            <td class="col-num">{formatNum(report.olderTotal.output)}</td>
                            <td class="col-num">{formatNum(report.olderTotal.total)}</td>
                            <td class="col-req">{formatNum(report.olderTotal.requests)}</td>
                        </tr>
                    {/if}
                    <tr class="total-row">
                        <td class="col-date">总计<span class="all-note">全部时间</span></td>
                        <td class="col-num">{formatNum(report.grandTotal.input)}</td>
                        <td class="col-num">{formatNum(report.grandTotal.output)}</td>
                        <td class="col-num strong">{formatNum(report.grandTotal.total)}</td>
                        <td class="col-req">{formatNum(report.grandTotal.requests)}</td>
                    </tr>
                </tfoot>
            </table>
        </div>
    </section>

    <!-- 底部：按 AI 模型维度统计 -->
    <section class="card">
        <div class="sec-head">
            <span class="sec-title">模型用量排行</span>
            <div class="scope-switch">
                <button
                    type="button"
                    class:active={modelScope === "window"}
                    on:click={() => (modelScope = "window")}
                >当前周期</button>
                <button
                    type="button"
                    class:active={modelScope === "all"}
                    on:click={() => (modelScope = "all")}
                >全部时间</button>
            </div>
        </div>
        {#if modelRows.length === 0}
            <div class="model-empty">该范围内暂无模型调用记录。</div>
        {:else}
            <div class="model-list">
                {#each modelRows as m}
                    <div class="model-item">
                        <div class="model-top">
                            <span class="model-name" title={m.modelKey}>{m.modelKey}</span>
                            <span class="model-share">{m.share}%</span>
                            <span class="model-total">{formatNum(m.total)}</span>
                        </div>
                        <div class="ratio-bar slim" aria-hidden="true">
                            {#if m.total > 0}
                                <span
                                    class="seg-in"
                                    style="width: {pct(m.input, modelRows[0].total)}"
                                ></span><span
                                    class="seg-out"
                                    style="width: {pct(m.output, modelRows[0].total)}"
                                ></span>
                            {/if}
                        </div>
                        <div class="model-meta">
                            入 {formatNum(m.input)} · 出 {formatNum(m.output)} · {formatNum(m.requests)} 次{#if m.imageCount > 0} · 含生图 {formatNum(m.imageCount)} 次{/if}{#if m.estimatedCount > 0} · 含估算 {formatNum(m.estimatedCount)} 次{/if}
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </section>

    <div class="foot-note">
        数据独立保存在本地 usage.json 中，清空或删除历史对话不会丢失统计；标 ~ 的数字表示接口未返回真实用量，已按字数粗略估算。
    </div>

    {#if hasAny}
        <div class="clear-wrap">
            {#if confirmClear}
                <div class="confirm-box">
                    <span>确定清空全部历史 token 统计？删掉后无法恢复。</span>
                    <div class="confirm-btns">
                        <button type="button" class="btn-no" on:click={() => (confirmClear = false)}>取消</button>
                        <button type="button" class="btn-yes" on:click={doClear}>确认清空</button>
                    </div>
                </div>
            {:else}
                <button type="button" class="clear-btn" on:click={() => (confirmClear = true)}>清空统计数据</button>
            {/if}
        </div>
    {/if}
</div>

<style>
    .stats-panel {
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        --st-in: #2f6b9a;
        --st-out: #7c5cdb;
        font-variant-numeric: tabular-nums;
    }
    :global([data-theme-mode="dark"]) .stats-panel {
        --st-in: #6ea8dc;
        --st-out: #a990f5;
    }

    .seg {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 3px;
        padding: 3px;
        border-radius: var(--ai-r-md);
        background: var(--ai-soft);
        border: 1px solid var(--ai-line);
    }
    .seg button {
        height: 28px;
        border: none;
        border-radius: var(--ai-r-sm);
        background: transparent;
        color: var(--ai-muted);
        font-size: 12.5px;
        font-weight: 500;
        font-family: inherit;
        cursor: pointer;
    }
    .seg button:hover {
        color: var(--ai-ink);
    }
    .seg button.active {
        background: var(--ai-bg);
        color: var(--ai-accent);
        font-weight: 600;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
    }

    .hero-card {
        padding: 12px 13px;
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-lg);
        background: var(--ai-soft);
    }
    .hero-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
    }
    .hero-label {
        font-size: 11.5px;
        color: var(--ai-muted);
        font-weight: 500;
    }
    .est-badge {
        font-size: 10.5px;
        padding: 1px 6px;
        border-radius: var(--ai-r-pill);
        border: 1px solid var(--ai-line);
        background: var(--ai-bg);
        color: var(--ai-muted);
    }
    .hero-total {
        margin-top: 4px;
        font-size: 26px;
        line-height: 1.2;
        font-weight: 700;
        letter-spacing: -0.02em;
        color: var(--ai-ink);
    }
    .hero-sub {
        margin-top: 3px;
        font-size: 11.5px;
        color: var(--ai-muted);
    }
    .hero-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-top: 10px;
    }
    .mini-kpi {
        padding: 7px 9px;
        border-radius: var(--ai-r-sm);
        background: var(--ai-bg);
        border: 1px solid var(--ai-line);
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 6px;
    }
    .kpi-name {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        color: var(--ai-muted);
    }
    .kpi-val {
        font-size: 14px;
        font-weight: 600;
        color: var(--ai-ink);
    }

    .dot {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        vertical-align: middle;
    }
    .dot.in {
        background: var(--st-in);
    }
    .dot.out {
        background: var(--st-out);
    }

    .ratio-bar {
        display: flex;
        height: 6px;
        margin-top: 9px;
        border-radius: var(--ai-r-pill);
        overflow: hidden;
        background: var(--ai-line);
    }
    .ratio-bar.slim {
        height: 5px;
        margin-top: 5px;
        background: var(--ai-soft);
    }
    .seg-in {
        display: block;
        height: 100%;
        background: var(--st-in);
    }
    .seg-out {
        display: block;
        height: 100%;
        background: var(--st-out);
    }

    .empty-box {
        padding: 14px 12px;
        text-align: center;
        font-size: 12px;
        line-height: 1.65;
        color: var(--ai-muted);
        border: 1px dashed var(--ai-line);
        border-radius: var(--ai-r-md);
    }

    .card {
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-lg);
        background: var(--ai-bg);
        overflow: hidden;
    }
    .sec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 11px;
        border-bottom: 1px solid var(--ai-line);
        background: var(--ai-soft);
    }
    .sec-title {
        font-size: 12px;
        font-weight: 600;
        color: var(--ai-ink);
    }
    .sec-tip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11px;
        color: var(--ai-muted);
    }

    .table-wrap {
        width: 100%;
        overflow-x: auto;
    }
    .usage-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 11.5px;
        line-height: 1.4;
    }
    .usage-table th {
        padding: 6px 6px;
        font-size: 11px;
        font-weight: 500;
        color: var(--ai-muted);
        border-bottom: 1px solid var(--ai-line);
        white-space: nowrap;
    }
    .usage-table td {
        padding: 6px 6px;
        border-bottom: 1px solid var(--ai-line);
        color: var(--ai-ink);
        vertical-align: middle;
    }
    .usage-table th:first-child,
    .usage-table td:first-child {
        padding-left: 10px;
    }
    .usage-table th:last-child,
    .usage-table td:last-child {
        padding-right: 10px;
    }
    .usage-table tbody tr:last-child td {
        border-bottom: none;
    }
    .usage-table tr.zero td {
        color: var(--ai-muted);
        opacity: 0.56;
    }
    .usage-table tr.current td:first-child {
        font-weight: 600;
    }
    .col-date {
        text-align: left;
        white-space: nowrap;
    }
    .col-num {
        text-align: right;
        white-space: nowrap;
    }
    .col-num.strong {
        font-weight: 600;
    }
    .col-req {
        text-align: right;
        color: var(--ai-muted);
        white-space: nowrap;
    }
    .date-top {
        display: inline-flex;
        align-items: center;
        gap: 4px;
    }
    .tag {
        font-size: 10px;
        padding: 0 4px;
        border-radius: 4px;
        background: var(--ai-accent-soft);
        color: var(--ai-accent);
        font-weight: 500;
    }
    .tilde {
        font-size: 11px;
        color: var(--ai-muted);
        font-weight: 600;
    }
    .row-bar {
        display: flex;
        height: 3px;
        width: 72px;
        margin-top: 3px;
        border-radius: var(--ai-r-pill);
        overflow: hidden;
        background: var(--ai-soft);
    }
    .rb-in {
        display: block;
        height: 100%;
        background: var(--st-in);
    }
    .rb-out {
        display: block;
        height: 100%;
        background: var(--st-out);
    }

    .usage-table tfoot td {
        border-top: 1px solid var(--ai-line);
        border-bottom: none;
        padding-top: 7px;
        padding-bottom: 7px;
    }
    .subtotal-row td {
        background: var(--ai-soft);
        font-weight: 500;
    }
    .older-row td {
        color: var(--ai-muted);
        font-size: 11px;
    }
    .total-row td {
        background: var(--ai-accent-soft);
        color: var(--ai-ink);
        font-weight: 700;
        border-top: 1px solid var(--ai-accent);
    }
    .all-note {
        margin-left: 5px;
        font-size: 10px;
        font-weight: 500;
        color: var(--ai-accent);
    }

    .scope-switch {
        display: inline-flex;
        gap: 2px;
        padding: 2px;
        border-radius: var(--ai-r-sm);
        background: var(--ai-bg);
        border: 1px solid var(--ai-line);
    }
    .scope-switch button {
        height: 20px;
        padding: 0 7px;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: var(--ai-muted);
        font-size: 10.5px;
        font-family: inherit;
        cursor: pointer;
    }
    .scope-switch button.active {
        background: var(--ai-accent-soft);
        color: var(--ai-accent);
        font-weight: 600;
    }

    .model-empty {
        padding: 16px 12px;
        text-align: center;
        font-size: 12px;
        color: var(--ai-muted);
    }
    .model-list {
        padding: 8px 11px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .model-item {
        display: flex;
        flex-direction: column;
    }
    .model-top {
        display: flex;
        align-items: baseline;
        gap: 6px;
        min-width: 0;
    }
    .model-name {
        flex: 1;
        min-width: 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--ai-ink);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .model-share {
        font-size: 11px;
        color: var(--ai-muted);
        flex-shrink: 0;
    }
    .model-total {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--ai-ink);
        flex-shrink: 0;
    }
    .model-meta {
        margin-top: 3px;
        font-size: 11px;
        color: var(--ai-muted);
    }

    .foot-note {
        font-size: 11px;
        line-height: 1.55;
        color: var(--ai-muted);
        padding: 0 2px;
    }

    .clear-wrap {
        padding-bottom: 6px;
    }
    .clear-btn {
        width: 100%;
        height: 30px;
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-sm);
        background: transparent;
        color: var(--ai-muted);
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
    }
    .clear-btn:hover {
        border-color: var(--ai-danger);
        color: var(--ai-danger);
    }
    .confirm-box {
        padding: 9px 11px;
        border: 1px solid var(--ai-danger);
        border-radius: var(--ai-r-sm);
        background: var(--ai-danger-soft);
        font-size: 12px;
        line-height: 1.5;
        color: var(--ai-ink);
    }
    .confirm-btns {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
        margin-top: 8px;
    }
    .btn-no,
    .btn-yes {
        height: 26px;
        padding: 0 11px;
        border: 1px solid var(--ai-line);
        border-radius: var(--ai-r-sm);
        background: var(--ai-bg);
        color: var(--ai-ink);
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
    }
    .btn-yes {
        border-color: var(--ai-danger);
        background: var(--ai-danger);
        color: #fff;
    }
</style>
