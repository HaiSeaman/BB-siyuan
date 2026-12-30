<script lang="ts">
    import { settings, updateSettings, updateSettingsWith, packModelRef, type Settings } from "../settings";
    import { endpointFor, headersFor, bodyFor, ProviderParser, type Protocol } from "../providers";
    import { THINKING_LEVELS, supportsThinking, type ThinkingLevel } from "../thinking";
    import { streamChat, fetchOnce } from "../net";
    import {
        createApi,
        togglePick,
        isPicked,
        fetchModels,
        isChatModel,
        isChatModelOf,
        isImageModel,
        isImageModelOf,
        mergeModels,
        type ApiConfig,
    } from "../apis";

    export let persist: (s: Settings) => void;
    /** 生成中：能看能改，只是这一轮已经发出去了 */
    export let busy = false;

    const PROTOCOLS: { value: Protocol; label: string; hint: string }[] = [
        { value: "openai", label: "OpenAI 兼容", hint: "绝大多数中转站用这个" },
        { value: "anthropic", label: "Claude 原生", hint: "走 /v1/messages" },
        { value: "gemini", label: "Gemini 原生", hint: "走 /v1beta/models" },
    ];

    const LEVEL_LABEL: Record<ThinkingLevel, string> = {
        off: "关",
        minimal: "最小",
        low: "低",
        medium: "中",
        high: "高",
        max: "最高",
    };

    $: cfg = $settings;
    // 直接读 store，不走 cfg：
    // Svelte 的响应式语句按依赖顺序执行，cfg 可能还没赋值，
    // 从它身上取 apis 会抛 "Cannot read properties of undefined"，
    // 整个设置面板就崩了（表现为打开设置什么都没反应）。
    $: canThink = supportsThinking(currentModel($settings));

    /** 当前顶层 Tab：API 与模型 / 对话参数 */
    let activeTab: "apis" | "params" = "apis";
    /** 哪套 API 正在详情页编辑；空字符串表示列表页 */
    let openId = "";
    /** 每张卡片的测试/拉取状态，用 id 分开存，避免互相串 */
    let testing: Record<string, boolean> = {};
    let testResult: Record<string, string> = {};
    let pulling: Record<string, boolean> = {};
    let newModelText: Record<string, string> = {};
    let showKey: Record<string, boolean> = {};
    let openMenuKey = "";
    let confirmDropApiId = "";
    let confirmClearMap: Record<string, { drop: number; tail: string }> = {};

    $: openApi = openId ? cfg.apis.find((a) => a.id === openId) || null : null;

    function shortHost(url: string): string {
        const raw = String(url || "").trim();
        if (!raw) return "未填地址";
        return raw
            .replace(/^https?:\/\//i, "")
            .replace(/\/(chat\/completions|messages|models)\/?$/i, "")
            .replace(/\/v\d+[a-z]*\/?$/i, "")
            .replace(/\/+$/, "");
    }

    function toggleKey(id: string) {
        showKey = { ...showKey, [id]: !showKey[id] };
    }

    function toggleModelMenu(apiId: string, model: string) {
        const key = `${apiId}::${model}`;
        openMenuKey = openMenuKey === key ? "" : key;
    }

    function closeMenus(e: MouseEvent) {
        if (!openMenuKey) return;
        const t = e.target as HTMLElement | null;
        if (t?.closest?.(".chip-more-wrap")) return;
        openMenuKey = "";
    }

    function onSettingsKeydown(e: KeyboardEvent) {
        if (e.key === "Escape" && openMenuKey) {
            openMenuKey = "";
            e.preventDefault();
        }
    }

    /** 当前选中的模型名；入参给 store 值，别读可能还没就绪的 cfg */
    function currentModel(s = $settings): string {
        const list = Array.isArray(s?.apis) ? s.apis : [];
        const a = list.find((x) => x.id === s.activeApiId) || list[0];
        return a?.model || "";
    }

    /**
     * 改某一套 API 的字段。
     *
     * 必须基于 store 里的最新值来改，不能用渲染用的 cfg 快照：
     * cfg 要等下一帧才更新，连续输入（比如地址框里快速打字）时
     * 后一次会用旧的列表覆盖前一次，表现成「打字丢字符」。
     */
    function patchApi(id: string, patch: Partial<ApiConfig>) {
        updateSettingsWith(
            (s) => {
                if (!s.apis.some((a) => a.id === id)) return s;
                const apis = s.apis.map((a) => (a.id === id ? { ...a, ...patch } : a));
                return { ...s, apis };
            },
            (s) => persist(s)
        );
    }

    /** 在 store 最新值上改某一个 API，避免并发输入时互相覆盖 */
    function updateApiWith(id: string, fn: (api: ApiConfig, all: ApiConfig[]) => Partial<ApiConfig> | null) {
        updateSettingsWith(
            (s) => {
                const target = s.apis.find((a) => a.id === id);
                if (!target) return s;
                const patch = fn(target, s.apis);
                if (!patch) return s;
                const apis = s.apis.map((a) => (a.id === id ? { ...a, ...patch } : a));
                return { ...s, apis };
            },
            (s) => persist(s)
        );
    }

    function addApi() {
        const api = createApi({ name: "新 API " + ($settings.apis.length + 1) });
        updateSettingsWith((s) => ({ ...s, apis: [...s.apis, api] }), (s) => persist(s));
        openId = api.id;
    }

    function removeApi(id: string) {
        const latest = $settings;
        if (latest.apis.length <= 1) {
            confirmDropApiId = "";
            testResult = { ...testResult, [id]: "至少要留一套 API，不能全删" };
            return;
        }
        if (confirmDropApiId !== id) {
            confirmDropApiId = id;
            return;
        }
        confirmDropApiId = "";
        if (openId === id) openId = "";
        const next = latest.apis.filter((a) => a.id !== id);
        const activeApiId = latest.activeApiId === id ? next[0].id : latest.activeApiId;
        updateSettingsWith((s) => ({ ...s, apis: next, activeApiId }), (s) => persist(s));
    }

    function useApi(id: string) {
        updateSettingsWith((s) => ({ ...s, activeApiId: id }), (s) => persist(s));
    }

    /** 把输入框里的名字加进这套 API 的模型清单 */
    function addModel(id: string) {
        const text = (newModelText[id] || "").trim();
        if (!text) return;
        newModelText = { ...newModelText, [id]: "" };
        updateApiWith(id, (api) => {
            if (api.models.includes(text)) return null;
            return {
                models: [...api.models, text],
                // 这套 API 还没有选中模型时，顺手选上
                model: api.model || text,
            };
        });
        testResult = { ...testResult, [id]: addModelHint(text) };
    }

    /** 手动添加也能标出用途，加完给一句人话 */
    function addModelHint(text: string): string {
        if (isImageModelOf(text, manualImage)) return `已加入画图模型：${text}。在面板里选它就会进生图模式。`;
        if (!isChatModelOf(text, manualImage)) return `已加入：${text}。注意这个名字看起来不能聊天，也不能生图。`;
        return `已加入聊天模型：${text}`;
    }

    /** 手动标成"这是画图模型"的名单。名字判断一定会漏，这是兜底 */
    $: manualImage = Array.isArray($settings?.imageModels) ? $settings.imageModels : [];

    /** 把某个模型标记/取消标记成画图模型 */
    function toggleManualImage(apiId: string, name: string) {
        openMenuKey = "";
        const on = manualImage.includes(name);
        updateSettingsWith(
            (s) => {
                const list = (Array.isArray(s.imageModels) ? s.imageModels : []).filter((m) => m !== name);
                if (!on) list.push(name);
                return { ...s, imageModels: list };
            },
            (s) => persist(s)
        );
        testResult = {
            ...testResult,
            [apiId]: on
                ? `已取消标记「${name}」`
                : `已把「${name}」标成画图模型。回到面板点「🎨 生图」就能用它。`,
        };
    }

    /** 这个名字（综合手动标记）是不是画图模型 */
    function isImg(m: string): boolean {
        return isImageModelOf(m, manualImage);
    }
    /** 这个名字（综合手动标记）能不能聊天 */
    function isChat(m: string): boolean {
        return isChatModelOf(m, manualImage);
    }

    /** 勾选/取消一个模型（多选，出现在顶栏的切换列表里） */
    function pickToggle(apiId: string, name: string) {
        updateSettingsWith(
            (st) => {
                const target = st.apis.find((a) => a.id === apiId);
                if (!target) return st;
                const next = togglePick(target, name);
                if (next === target) {
                    testResult = { ...testResult, [apiId]: `「${name}」正在用，不能取消勾选。先切到别的模型。` };
                    return st;
                }
                const apis = st.apis.map((a) => (a.id === apiId ? next : a));
                return { ...st, apis };
            },
            (x) => persist(x)
        );
    }

    /** 删模型后该留哪个当当前模型：能聊天的最合适，其次画图的，一个都没有就留空 */
    function fallbackModel(models: string[]): string {
        const usable = models.find((m) => isChatModelOf(m, manualImage));
        if (usable) return usable;
        const drawable = models.find((m) => isImageModelOf(m, manualImage));
        if (drawable) return drawable;
        return models[0] || "";
    }

    /** 卡片里的模型按用途分成三组，界面上一眼能分清 */
    function chatModelsOf(api: ApiConfig): string[] {
        return (api?.models || []).filter((m) => isChat(m));
    }
    function imageModelsOf(api: ApiConfig): string[] {
        return (api?.models || []).filter((m) => isImg(m));
    }
    function deadModelsOf(api: ApiConfig): string[] {
        return (api?.models || []).filter((m) => !isChat(m) && !isImg(m));
    }

    function removeModel(id: string, model: string) {
        openMenuKey = "";
        updateApiWith(id, (api) => {
            const models = api.models.filter((m) => m !== model);
            // 删掉的正好是当前模型：退回下一个能聊天的，别留不存在的名字、
            // 也别退回 embedding 那种一发就 400 的
            return { models, model: models.includes(api.model) ? api.model : fallbackModel(models) };
        });
    }

    /**
     * 点模型名 = 设为当前，并且把「当前用哪套 API」也一起切过去。
     *
     * 以前只改了 model 字段，activeApiId 没动：在 B 卡片点模型，
     * 顶栏还显示 A 的模型，发出去的还是 A 的模型，用户看到的就是「点了没反应」。
     *
     * 另外：点到能聊天的模型时，顺手记一笔「上次用的聊天模型」，
     * 之后切到画图模型了，「优化提示词」还能找回它。
     */
    function pickModel(id: string, model: string) {
        const chatty = isChatModelOf(model, manualImage);
        const drawy = isImageModelOf(model, manualImage);
        updateSettingsWith(
            (s) => {
                if (!s.apis.some((a) => a.id === id)) return s;
                const apis = s.apis.map((a) => (a.id === id ? { ...a, model } : a));
                const next: any = { ...s, apis, activeApiId: id };
                if (chatty) next.lastChatModel = packModelRef(id, model);
                return next;
            },
            (s) => persist(s)
        );
        testResult = {
            ...testResult,
            [id]: busy
                ? `已切到 ${model}。这一轮已经发出去了，下一轮生效。`
                : drawy
                ? `已切到 ${model}。这是画图模型，在面板里会进入生图模式。`
                : `已切到 ${model}。点「测试这个 API」可以验证它能不能用。`,
        };
    }

    function clearModelsPlan(
        id: string
    ):
        | { error: string }
        | { api: ApiConfig | undefined; all: string[]; pickedList: string[]; keepSet: Set<string>; drop: number; tail: string } {
        const api = $settings.apis.find((a) => a.id === id);
        const all = api?.models || [];
        if (!all.length) return { error: "这套 API 本来就没有模型" };

        // 勾选的（老对象没有 picked 时按"全选"处理，此时没有可清除的）
        const pickedList = Array.isArray(api?.picked) ? api.picked : all;
        const keepSet = new Set<string>([
            ...pickedList,
            ...all.filter((m) => isImageModelOf(m, manualImage)),
        ]);
        if (api?.model) keepSet.add(api.model);

        const drop = all.length - keepSet.size;
        if (drop <= 0) {
            return { error: "所有模型都被勾选/在用/是画图模型，没有可清除的" };
        }

        const keptPicked = pickedList.filter((m) => all.includes(m)).length;
        const keptImage = all.filter((m) => isImageModelOf(m, manualImage) && !pickedList.includes(m)).length;
        const parts: string[] = [];
        if (keptPicked) parts.push(`勾选的 ${keptPicked} 个`);
        if (keptImage) parts.push(`画图模型 ${keptImage} 个`);
        const tail = parts.length ? `（保留：${parts.join("、")}）` : "";

        return { api, all, pickedList, keepSet, drop, tail };
    }

    function clearModels(id: string) {
        const plan = clearModelsPlan(id);
        if ("error" in plan) {
            const next = { ...confirmClearMap };
            delete next[id];
            confirmClearMap = next;
            testResult = { ...testResult, [id]: plan.error };
            return;
        }
        confirmClearMap = { ...confirmClearMap, [id]: { drop: plan.drop, tail: plan.tail } };
    }

    function cancelClearModels(id: string) {
        const next = { ...confirmClearMap };
        delete next[id];
        confirmClearMap = next;
    }

    function confirmClearModels(id: string) {
        openMenuKey = "";
        cancelClearModels(id);
        const plan = clearModelsPlan(id);
        if ("error" in plan) {
            testResult = { ...testResult, [id]: plan.error };
            return;
        }
        const nextModels = plan.all.filter((m) => plan.keepSet.has(m));
        const nextPicked = plan.pickedList.filter((m) => nextModels.includes(m));
        updateApiWith(id, () => ({
            models: nextModels,
            picked: nextPicked,
            // 当前模型一定还在（上面已经加进 keepSet）
            model: plan.api?.model && nextModels.includes(plan.api.model) ? plan.api.model : nextModels[0] || "",
        }));
        testResult = { ...testResult, [id]: `已清除 ${plan.drop} 个没勾选的${plan.tail}` };
    }

    function patch(p: Partial<Settings>) {
        updateSettings(p, (s) => persist(s));
    }

    /**
     * 数字输入框的写入。
     *
     * 坑：用户把框里的数字全选删掉准备重打时，bind:value 会得到 null，
     * `+null` 变成 0 直接存盘 —— 于是 max_tokens 从 4096 变成 0，之后每次请求都 400。
     * 所以这里拦一道：值不合法就当作"用户还在编辑"，不覆盖已有设置。
     */
    function setNumber(key: keyof Settings, min: number, max: number, allowZero = false) {
        return () => {
            const v = $settings[key] as unknown as number;
            if (v === null || v === undefined || Number.isNaN(v)) return;
            const n = Math.round(Number(v) * 100) / 100;
            if (!Number.isFinite(n)) return;
            if (!allowZero && n === 0) return;
            patch({ [key]: Math.min(max, Math.max(min, n)) } as Partial<Settings>);
        };
    }

    /**
     * 从服务商拉模型清单。
     * 走和发消息同一条通道（桌面主进程 / 手机内核转发），手机上也能用。
     *
     * 只往清单里加，绝不自动选中：中转站的清单头一个常是 embedding，
     * 自动选上就会发一次必失败的请求，用户以为是「拉来的不能用」。
     *
     * 画图模型也会一起拉进来（以前是被当垃圾丢掉的），
     * 主人要拿它们生图，丢了等于生图功能没入口。
     */
    async function pullModels(api: ApiConfig) {
        if (pulling[api.id]) return;
        pulling = { ...pulling, [api.id]: true };
        testResult = { ...testResult, [api.id]: "正在拉取模型清单…" };
        try {
            const r = await fetchModels(api, fetchOnce as any);
            if (r.error) {
                testResult = { ...testResult, [api.id]: "拉取失败：" + r.error };
                return;
            }
            const incoming = [...r.models, ...r.imageModels];
            let added = 0;
            updateApiWith(api.id, (current) => {
                const merged = mergeModels(current.models, incoming);
                added = merged.length - current.models.length;
                // 一个模型都没有时才顺手选第一个能聊天的；已经选过就不动它
                const model = current.model || fallbackModel(r.models.length ? r.models : incoming);
                return { models: merged, model };
            });
            const skippedNote = r.skipped ? `，另有 ${r.skipped} 个不能用的已跳过` : "";
            const imageNote = r.imageModels.length ? `，其中 ${r.imageModels.length} 个是画图模型` : "";
            const nextNote = added
                ? "。点模型名选用，再点「测试这个 API」验证"
                : "。这些之前都拉过了，点模型名选用";
            testResult = {
                ...testResult,
                [api.id]: `拉到 ${incoming.length} 个模型（新增 ${added} 个）${imageNote}${skippedNote}${nextNote}`,
            };
        } finally {
            pulling = { ...pulling, [api.id]: false };
        }
    }

    /** 测试这一套能不能通：用它的第一个模型发一句「回两个字」 */
    async function testConn(api: ApiConfig) {
        if (testing[api.id]) return;
        testing = { ...testing, [api.id]: true };
        testResult = { ...testResult, [api.id]: "正在测试…" };

        if (!api.baseURL.trim()) {
            testing = { ...testing, [api.id]: false };
            testResult = { ...testResult, [api.id]: "先填接口地址" };
            return;
        }
        const model = api.model || api.models[0] || "";
        if (!model) {
            testing = { ...testing, [api.id]: false };
            testResult = { ...testResult, [api.id]: "先加一个模型名" };
            return;
        }

        let text = "";
        let done = false;
        let timer: any = null;
        let handle: { abort: () => void } | null = null;
        const settle = (msg: string) => {
            if (done) return;
            done = true;
            if (timer) clearTimeout(timer);
            testing = { ...testing, [api.id]: false };
            testResult = { ...testResult, [api.id]: msg };
        };

        const parser = new ProviderParser(
            api.protocol,
            (t) => (text += t),
            () => {}
        );

        // 全局偏好（温度/上限/思考）跟当前设置走，只是把模型换成这套 API 的
        const runCfg = { ...$settings, ...api, model };

        handle = streamChat(
            {
                url: endpointFor(api.protocol, api.baseURL, model),
                headers: headersFor(api.protocol, api),
                body: JSON.stringify(
                    bodyFor(api.protocol, { ...runCfg, maxTokens: 256 }, [
                        { role: "user", content: "回复两个字：收到" },
                    ])
                ),
            },
            {
                onDelta: (chunk) => {
                    try {
                        parser.push(chunk);
                    } catch (e: any) {
                        settle("失败：" + (e?.message || e));
                    }
                },
                onEnd: (err) => {
                    if (err) return settle("失败：" + err);
                    try {
                        parser.end();
                    } catch (e: any) {
                        return settle("失败：" + (e?.message || e));
                    }
                    settle(text ? "通了，模型回了：" + text.trim().slice(0, 40) : "通了，但没返回内容，检查模型名");
                },
            }
        );

        // 兜底：30 秒还没结果就报超时，同时真正掐断底层请求
        timer = setTimeout(() => {
            if (done) return;
            try {
                handle?.abort();
            } catch {}
            settle("失败：30 秒内没有响应，检查地址是否可达");
        }, 30000);
    }
</script>

<svelte:window on:click={closeMenus} on:keydown={onSettingsKeydown} />

<div class="settings">
    <div class="tabs" role="tablist" aria-label="设置分类">
        <button
            class="tab"
            class:active={activeTab === "apis"}
            role="tab"
            aria-selected={activeTab === "apis"}
            on:click={() => { activeTab = "apis"; openMenuKey = ""; }}
        >API 与模型</button>
        <button
            class="tab"
            class:active={activeTab === "params"}
            role="tab"
            aria-selected={activeTab === "params"}
            on:click={() => { activeTab = "params"; openMenuKey = ""; }}
        >对话参数</button>
    </div>

    <div class="tab-body">
        {#if activeTab === "apis"}
            {#if openApi}
                {@const api = openApi}
                <div class="api-card active editing">
                    <div class="detail-head">
                        <button class="back-btn" on:click={() => { openId = ""; openMenuKey = ""; confirmDropApiId = ""; }}>
                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <path d="M10 3.5 5.5 8 10 12.5" />
                            </svg>
                            返回列表
                        </button>
                        <span class="grow"></span>
                        {#if api.id === cfg.activeApiId}
                            <span class="tag">当前使用</span>
                        {:else}
                            <button class="card-btn" on:click={() => useApi(api.id)}>设为当前</button>
                        {/if}
                    </div>

                    <label class="f">
                        <span>服务名称</span>
                        <input
                            class="card-name"
                            value={api.name}
                            placeholder="例如：中转站 A、官方接口"
                            on:input={(e) => patchApi(api.id, { name: e.currentTarget.value })}
                        />
                    </label>

                    <div class="f">
                        <span>接口协议</span>
                        <div class="seg">
                            {#each PROTOCOLS as p}
                                <button
                                    class:active={api.protocol === p.value}
                                    on:click={() => patchApi(api.id, { protocol: p.value })}
                                >{p.label}</button>
                            {/each}
                        </div>
                        <small class="seg-hint">{PROTOCOLS.find((p) => p.value === api.protocol)?.hint}</small>
                    </div>

                    <label class="f">
                        <span>接口地址</span>
                        <input
                            value={api.baseURL}
                            placeholder="http://192.168.1.8:17864/v1"
                            on:input={(e) => patchApi(api.id, { baseURL: e.currentTarget.value })}
                        />
                    </label>

                    <div class="f">
                        <label for="api-key-{api.id}" class="f-label">API Key</label>
                        <div class="key-wrap">
                            <input
                                id="api-key-{api.id}"
                                type={showKey[api.id] ? "text" : "password"}
                                value={api.apiKey}
                                placeholder="sk-..."
                                on:input={(e) => patchApi(api.id, { apiKey: e.currentTarget.value })}
                            />
                            <button
                                class="eye-btn"
                                type="button"
                                on:click={() => toggleKey(api.id)}
                                title={showKey[api.id] ? "隐藏密钥" : "显示密钥"}
                                aria-label={showKey[api.id] ? "隐藏密钥" : "显示密钥"}
                            >
                                {#if showKey[api.id]}
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
                                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
                                        <line x1="1" y1="1" x2="23" y2="23" />
                                    </svg>
                                {:else}
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                                        <circle cx="12" cy="12" r="3" />
                                    </svg>
                                {/if}
                            </button>
                        </div>
                    </div>

                    <div class="f model-section">
                        <div class="model-head">
                            <span>模型（{api.models.length}）</span>
                            {#if api.models.length > 1}
                                <button class="clear-all" on:click={() => clearModels(api.id)} title="清掉未勾选、非画图且未在使用的模型">
                                    清除其他模型
                                </button>
                            {/if}
                        </div>

                        {#if confirmClearMap[api.id]}
                            <div class="confirm-bar">
                                <span>清除 {confirmClearMap[api.id].drop} 个未勾选的模型{confirmClearMap[api.id].tail}？</span>
                                <div class="confirm-btns">
                                    <button class="confirm-no" on:click={() => cancelClearModels(api.id)}>取消</button>
                                    <button class="confirm-yes" on:click={() => confirmClearModels(api.id)}>确认清除</button>
                                </div>
                            </div>
                        {/if}

                        {#if api.models.length === 0}
                            <div class="model-empty">还没有模型，手动输入或点「从接口拉取」。</div>
                        {:else}
                            {#if chatModelsOf(api).length}
                                <div class="group-label">聊天模型</div>
                                <div class="model-table">
                                    {#each chatModelsOf(api) as m}
                                        {@const menuKey = `${api.id}::${m}`}
                                        <div class="model-chip" class:active={api.model === m} class:unpicked={!isPicked(api, m)}>
                                            <button
                                                class="chip-pick"
                                                class:on={isPicked(api, m)}
                                                on:click={() => pickToggle(api.id, m)}
                                                title={isPicked(api, m) ? "会出现在顶栏切换菜单，点此取消" : "点此勾选到顶栏切换菜单"}
                                                aria-label={isPicked(api, m) ? `取消勾选 ${m}` : `勾选 ${m}`}
                                            >
                                                <span class="pick-box">
                                                    {#if isPicked(api, m)}
                                                        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5l6-7" /></svg>
                                                    {/if}
                                                </span>
                                            </button>
                                            <button
                                                class="chip-name"
                                                on:click={() => pickModel(api.id, m)}
                                                title="点击切换到此模型"
                                            >{m}</button>
                                            <span class="chip-kind">聊天</span>
                                            <div class="chip-more-wrap">
                                                <button
                                                    class="chip-more"
                                                    on:click|stopPropagation={() => toggleModelMenu(api.id, m)}
                                                    title="更多操作"
                                                    aria-label={`${m} 更多操作`}
                                                >
                                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                                        <circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" />
                                                    </svg>
                                                </button>
                                                {#if openMenuKey === menuKey}
                                                    <div class="chip-menu">
                                                        <button class="chip-mark" on:click={() => toggleManualImage(api.id, m)}>
                                                            {manualImage.includes(m) ? "取消画图标记" : "标为画图"}
                                                        </button>
                                                        <button class="chip-x" on:click={() => removeModel(api.id, m)}>删除模型</button>
                                                    </div>
                                                {/if}
                                            </div>
                                        </div>
                                    {/each}
                                </div>
                            {/if}

                            {#if imageModelsOf(api).length}
                                <div class="group-label image">画图模型</div>
                                <div class="model-table">
                                    {#each imageModelsOf(api) as m}
                                        {@const menuKey = `${api.id}::${m}`}
                                        <div class="model-chip image" class:active={api.model === m} class:unpicked={!isPicked(api, m)}>
                                            <button
                                                class="chip-pick"
                                                class:on={isPicked(api, m)}
                                                on:click={() => pickToggle(api.id, m)}
                                                title={isPicked(api, m) ? "会出现在顶栏切换菜单，点此取消" : "点此勾选到顶栏切换菜单"}
                                                aria-label={isPicked(api, m) ? `取消勾选 ${m}` : `勾选 ${m}`}
                                            >
                                                <span class="pick-box">
                                                    {#if isPicked(api, m)}
                                                        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5l6-7" /></svg>
                                                    {/if}
                                                </span>
                                            </button>
                                            <button
                                                class="chip-name"
                                                on:click={() => pickModel(api.id, m)}
                                                title="点击切换到此画图模型"
                                            >{m}</button>
                                            <span class="chip-kind image">画图</span>
                                            <div class="chip-more-wrap">
                                                <button
                                                    class="chip-more"
                                                    on:click|stopPropagation={() => toggleModelMenu(api.id, m)}
                                                    title="更多操作"
                                                    aria-label={`${m} 更多操作`}
                                                >
                                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                                        <circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" />
                                                    </svg>
                                                </button>
                                                {#if openMenuKey === menuKey}
                                                    <div class="chip-menu">
                                                        <button class="chip-mark" on:click={() => toggleManualImage(api.id, m)}>
                                                            {manualImage.includes(m) ? "改回聊天模型" : "手动标记画图"}
                                                        </button>
                                                        <button class="chip-x" on:click={() => removeModel(api.id, m)}>删除模型</button>
                                                    </div>
                                                {/if}
                                            </div>
                                        </div>
                                    {/each}
                                </div>
                            {/if}

                            {#if deadModelsOf(api).length}
                                <div class="group-label dead">不可用模型</div>
                                <div class="model-table">
                                    {#each deadModelsOf(api) as m}
                                        {@const menuKey = `${api.id}::${m}`}
                                        <div class="model-chip bad" class:active={api.model === m}>
                                            <button
                                                class="chip-pick"
                                                class:on={isPicked(api, m)}
                                                on:click={() => pickToggle(api.id, m)}
                                                title="勾选后也会出现在顶栏"
                                                aria-label={isPicked(api, m) ? `取消勾选 ${m}` : `勾选 ${m}`}
                                            >
                                                <span class="pick-box">
                                                    {#if isPicked(api, m)}
                                                        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5l6-7" /></svg>
                                                    {/if}
                                                </span>
                                            </button>
                                            <button
                                                class="chip-name"
                                                on:click={() => pickModel(api.id, m)}
                                                title="嵌入/语音模型不能聊天或生图"
                                            >{m}</button>
                                            <span class="chip-kind">不可用</span>
                                            <div class="chip-more-wrap">
                                                <button
                                                    class="chip-more"
                                                    on:click|stopPropagation={() => toggleModelMenu(api.id, m)}
                                                    title="更多操作"
                                                    aria-label={`${m} 更多操作`}
                                                >
                                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                                        <circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" />
                                                    </svg>
                                                </button>
                                                {#if openMenuKey === menuKey}
                                                    <div class="chip-menu">
                                                        <button class="chip-mark" on:click={() => toggleManualImage(api.id, m)}>标为画图</button>
                                                        <button class="chip-x" on:click={() => removeModel(api.id, m)}>删除模型</button>
                                                    </div>
                                                {/if}
                                            </div>
                                        </div>
                                    {/each}
                                </div>
                            {/if}
                        {/if}

                        <div class="model-add">
                            <input
                                value={newModelText[api.id] || ""}
                                placeholder="输入模型名，例如 gpt-image-1"
                                on:input={(e) => (newModelText = { ...newModelText, [api.id]: e.currentTarget.value })}
                                on:keydown={(e) => { if (e.key === "Enter") { e.preventDefault(); addModel(api.id); } }}
                            />
                            <button on:click={() => addModel(api.id)}>添加</button>
                            <button class="pull" on:click={() => pullModels(api)} disabled={pulling[api.id]}>
                                {pulling[api.id] ? "拉取中…" : "从接口拉取"}
                            </button>
                        </div>
                        <small class="model-tip">勾选控制是否出现在顶栏切换菜单；点模型名立即切换。</small>
                    </div>

                    <div class="card-foot">
                        <button class="test" on:click={() => testConn(api)} disabled={testing[api.id]}>
                            {testing[api.id] ? "测试中…" : "测试这个 API"}
                        </button>
                        <span class="grow"></span>
                        {#if confirmDropApiId === api.id}
                            <button class="card-btn" on:click={() => (confirmDropApiId = "")}>取消</button>
                            <button class="card-del confirm" on:click={() => removeApi(api.id)}>确认删除</button>
                        {:else}
                            <button class="card-del" on:click={() => removeApi(api.id)}>删除此服务</button>
                        {/if}
                    </div>

                    {#if testResult[api.id]}
                        <div class="res" class:err={/^失败|^拉取失败|至少要留/.test(testResult[api.id])}>{testResult[api.id]}</div>
                    {/if}
                </div>
            {:else}
                <div class="head">
                    <span class="head-title">已接入的服务（{cfg.apis.length}）</span>
                    <button class="add-api" on:click={addApi}>+ 添加 API</button>
                </div>
                <p class="hint">配好常用服务后，可在主界面顶栏直接切换模型。</p>

                <div class="api-list">
                    {#each cfg.apis as api (api.id)}
                        <div class="api-card" class:active={api.id === cfg.activeApiId}>
                            <button class="collapsed" on:click={() => { openId = api.id; confirmDropApiId = ""; openMenuKey = ""; }}>
                                <span class="dot" class:ok={api.id === cfg.activeApiId}></span>
                                <span class="row-main">
                                    <span class="row-title-line">
                                        <span class="row-name">{api.name || "未命名服务"}</span>
                                        {#if api.id === cfg.activeApiId}
                                            <span class="tag">当前使用</span>
                                        {/if}
                                    </span>
                                    <span class="collapsed-line">
                                        {PROTOCOLS.find((p) => p.value === api.protocol)?.label} · {shortHost(api.baseURL)} · {api.models.length} 个模型
                                    </span>
                                </span>
                            </button>
                            <div class="row-actions">
                                {#if api.id !== cfg.activeApiId}
                                    <button class="card-btn quick-use" on:click={() => useApi(api.id)}>设为当前</button>
                                {/if}
                                <button class="row-edit" on:click={() => { openId = api.id; confirmDropApiId = ""; openMenuKey = ""; }} aria-label={`编辑 ${api.name || "未命名服务"}`}>
                                    编辑
                                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
                                </button>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        {:else}
            <div class="params">
                <div class="field">
                    <span class="field-label">思考强度</span>
                    <div class="grid3">
                        {#each THINKING_LEVELS as lv}
                            <button class:active={cfg.thinking === lv} on:click={() => patch({ thinking: lv })}>
                                {LEVEL_LABEL[lv]}
                            </button>
                        {/each}
                    </div>
                    {#if canThink}
                        <small>档位会自动映射成当前模型支持的写法（例如 glm 的「中」会升为 high）。</small>
                    {:else}
                        <small>当前模型不支持思考档位，此项暂不生效。</small>
                    {/if}
                </div>

                <label class="field checkbox">
                    <input type="checkbox" bind:checked={$settings.showReasoning} on:change={() => patch({ showReasoning: $settings.showReasoning })} />
                    <span>显示思考过程</span>
                </label>

                <div class="grid2">
                    <label class="field">
                        <span class="field-label">温度</span>
                        <input type="number" min="0" max="2" step="0.1" bind:value={$settings.temperature} on:input={setNumber("temperature", 0, 2)} />
                    </label>
                    <label class="field">
                        <span class="field-label">最大输出 tokens</span>
                        <input type="number" min="256" max="64000" step="256" bind:value={$settings.maxTokens} on:input={setNumber("maxTokens", 256, 64000)} />
                    </label>
                </div>

                <div class="grid2">
                    <label class="field">
                        <span class="field-label">携带历史条数</span>
                        <input type="number" min="1" max="50" bind:value={$settings.contextMessages} on:input={setNumber("contextMessages", 1, 50)} />
                        <small>10 条适合日常对话。</small>
                    </label>
                    <label class="field">
                        <span class="field-label">上下文上限</span>
                        <input type="number" min="0" step="1000" bind:value={$settings.contextLimit} on:input={setNumber("contextLimit", 0, 4000000, true)} />
                        <small>填 0 表示不检查。</small>
                    </label>
                </div>

                <div class="privacy-note">改动自动保存。地址与密钥明文存于本地插件数据目录，请勿公开截图。</div>
            </div>
        {/if}
    </div>
</div>

<style>
    .settings {
        display: flex;
        flex-direction: column;
        height: 100%;
        font-size: 13px;
        color: var(--ai-ink, var(--b3-theme-on-background));
        box-sizing: border-box;
    }

    /* ---------- 顶部下划线 Tab ---------- */
    .tabs {
        display: flex;
        gap: 4px;
        padding: 0 14px;
        border-bottom: 1px solid var(--ai-line, var(--b3-border-color));
        flex-shrink: 0;
    }
    .tab {
        position: relative;
        height: 38px;
        padding: 0 10px;
        border: none;
        background: transparent;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        font-size: 12.5px;
        font-weight: 500;
        font-family: inherit;
        cursor: pointer;
    }
    .tab:hover {
        color: var(--ai-ink, var(--b3-theme-on-background));
    }
    .tab.active {
        color: var(--ai-accent, var(--b3-theme-primary));
        font-weight: 600;
    }
    .tab.active::after {
        content: "";
        position: absolute;
        left: 6px;
        right: 6px;
        bottom: 0;
        height: 2px;
        border-radius: 2px 2px 0 0;
        background: var(--ai-accent, var(--b3-theme-primary));
    }

    .tab-body {
        flex: 1;
        overflow-y: auto;
        padding: 14px;
        min-height: 0;
    }
    .grow {
        flex: 1;
    }

    /* ---------- 服务列表 ---------- */
    .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .head-title {
        font-size: 13px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }
    .add-api {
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
    .add-api:hover {
        background: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-on-accent, var(--b3-theme-on-primary));
    }
    .hint {
        margin: 6px 0 12px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.8;
    }
    .api-list {
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        overflow: hidden;
        background: var(--ai-bg, var(--b3-theme-background));
    }
    .api-list .api-card {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 10px 4px 0;
        border-bottom: 1px solid var(--ai-line, var(--b3-border-color));
        position: relative;
    }
    .api-list .api-card:last-child {
        border-bottom: none;
    }
    .api-list .api-card.active {
        background: var(--ai-soft, var(--b3-theme-surface));
    }
    .api-list .api-card.active::before {
        content: "";
        position: absolute;
        left: 0;
        top: 8px;
        bottom: 8px;
        width: 3px;
        border-radius: 0 2px 2px 0;
        background: var(--ai-accent, var(--b3-theme-primary));
    }
    .collapsed {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 6px 10px 14px;
        border: none;
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
        font-family: inherit;
    }
    .collapsed:hover .row-name {
        color: var(--ai-accent, var(--b3-theme-primary));
    }
    .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--ai-muted, var(--b3-border-color));
        opacity: 0.35;
        flex-shrink: 0;
    }
    .dot.ok {
        background: var(--ai-ok, #1f883d);
        opacity: 1;
    }
    .row-main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
    }
    .row-title-line {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
    }
    .row-name {
        font-size: 13px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .collapsed-line {
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.76;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .row-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
    }
    .row-edit {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        height: 26px;
        padding: 0 6px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        font-size: 12px;
        font-family: inherit;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        cursor: pointer;
        flex-shrink: 0;
    }
    .row-edit:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
        color: var(--ai-accent, var(--b3-theme-primary));
    }
    .quick-use {
        flex-shrink: 0;
    }

    /* ---------- 详情编辑页 ---------- */
    .api-card.editing {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .detail-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-bottom: 12px;
        margin-bottom: 12px;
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
    .tag {
        padding: 2px 8px;
        border-radius: var(--ai-r-pill, 999px);
        background: var(--ai-accent-soft, rgba(128, 128, 128, 0.14));
        color: var(--ai-accent, var(--b3-theme-primary));
        font-size: 11px;
        font-weight: 600;
        flex-shrink: 0;
    }
    .card-btn {
        height: 26px;
        padding: 0 9px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 11.5px;
        font-family: inherit;
        cursor: pointer;
        flex-shrink: 0;
    }
    .card-btn:hover {
        border-color: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-accent, var(--b3-theme-primary));
    }

    .f {
        display: block;
        margin-bottom: 12px;
    }
    .f > span,
    .f-label {
        display: block;
        margin-bottom: 5px;
        font-size: 12px;
        font-weight: 500;
        color: var(--ai-muted, var(--b3-theme-on-surface));
    }
    input {
        width: 100%;
        height: 34px;
        box-sizing: border-box;
        padding: 0 10px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-bg, var(--b3-theme-background));
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12.5px;
        font-family: inherit;
    }
    input:focus {
        outline: none;
        border-color: var(--ai-accent, var(--b3-theme-primary));
    }

    .key-wrap {
        position: relative;
        display: flex;
        align-items: center;
    }
    .key-wrap input {
        padding-right: 36px;
        font-family: var(--ai-mono, ui-monospace, monospace);
        font-size: 12px;
    }
    .eye-btn {
        position: absolute;
        right: 4px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        cursor: pointer;
    }
    .eye-btn:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
        color: var(--ai-ink, var(--b3-theme-on-background));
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
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
    }
    .seg button.active {
        background: var(--ai-bg, var(--b3-theme-background));
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-weight: 600;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .seg-hint {
        display: block;
        margin-top: 4px;
        font-size: 11.5px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
    }

    /* ---------- 模型行列表 ---------- */
    .model-section {
        margin-top: 4px;
    }
    .model-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
        font-size: 12px;
        font-weight: 500;
        color: var(--ai-muted, var(--b3-theme-on-surface));
    }
    .clear-all {
        border: none;
        background: none;
        padding: 2px 4px;
        font-size: 11.5px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        cursor: pointer;
        font-family: inherit;
    }
    .clear-all:hover {
        color: var(--ai-danger, var(--b3-theme-error));
    }
    .confirm-bar {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 9px 10px;
        margin-bottom: 8px;
        border: 1px solid var(--ai-danger, var(--b3-theme-error));
        border-radius: var(--ai-r-md, 8px);
        background: var(--ai-danger-soft, transparent);
        font-size: 12px;
        line-height: 1.5;
    }
    .confirm-btns {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
    }
    .confirm-yes,
    .confirm-no {
        height: 26px;
        padding: 0 10px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-bg, var(--b3-theme-background));
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 11.5px;
        font-family: inherit;
        cursor: pointer;
    }
    .confirm-yes {
        border-color: var(--ai-danger, var(--b3-theme-error));
        background: var(--ai-danger, var(--b3-theme-error));
        color: #fff;
    }

    .group-label {
        margin: 8px 0 4px;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ai-muted, var(--b3-theme-on-surface));
    }
    .group-label.image {
        color: var(--ai-img, #2f6b9a);
    }
    .group-label.dead {
        opacity: 0.7;
    }
    .model-table {
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        background: var(--ai-bg, var(--b3-theme-background));
        margin-bottom: 6px;
    }
    .model-chip {
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 36px;
        padding: 0 6px 0 4px;
        border-bottom: 1px solid var(--ai-line, var(--b3-border-color));
    }
    .model-chip:last-child {
        border-bottom: none;
    }
    .model-chip.active {
        background: var(--ai-accent-soft, rgba(128, 128, 128, 0.1));
    }
    .model-chip.image.active {
        background: var(--ai-img-soft, rgba(47, 107, 154, 0.12));
    }
    .model-chip.bad {
        opacity: 0.68;
    }
    .chip-pick {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        cursor: pointer;
        flex-shrink: 0;
    }
    .chip-pick:hover .pick-box {
        border-color: var(--ai-accent, var(--b3-theme-primary));
    }
    .pick-box {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 15px;
        height: 15px;
        border: 1.5px solid var(--ai-line, var(--b3-border-color));
        border-radius: 4px;
        background: var(--ai-bg, var(--b3-theme-background));
        color: transparent;
    }
    .chip-pick.on .pick-box {
        background: var(--ai-accent, var(--b3-theme-primary));
        border-color: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-on-accent, var(--b3-theme-on-primary));
    }
    .chip-name {
        flex: 1;
        min-width: 0;
        border: none;
        background: none;
        padding: 6px 2px;
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12.5px;
        font-family: inherit;
        text-align: left;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        cursor: pointer;
    }
    .model-chip.unpicked .chip-name {
        opacity: 0.6;
    }
    .model-chip.active .chip-name {
        color: var(--ai-accent, var(--b3-theme-primary));
        font-weight: 600;
    }
    .model-chip.image.active .chip-name {
        color: var(--ai-img, #2f6b9a);
    }
    .chip-kind {
        flex-shrink: 0;
        padding: 1px 6px;
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-soft, var(--b3-theme-surface));
        color: var(--ai-muted, var(--b3-theme-on-surface));
        font-size: 11px;
        font-weight: 500;
    }
    .chip-kind.image {
        background: var(--ai-img-soft, rgba(47, 107, 154, 0.12));
        color: var(--ai-img, #2f6b9a);
    }
    .chip-more-wrap {
        position: relative;
        flex-shrink: 0;
    }
    .chip-more {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        cursor: pointer;
    }
    .chip-more:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
        color: var(--ai-ink, var(--b3-theme-on-background));
    }
    .chip-menu {
        position: absolute;
        top: calc(100% + 2px);
        right: 0;
        z-index: 20;
        min-width: 118px;
        padding: 4px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        background: var(--ai-bg, var(--b3-theme-background));
        box-shadow: var(--ai-shadow, 0 8px 24px rgba(0, 0, 0, 0.16));
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .chip-mark,
    .chip-x {
        width: 100%;
        padding: 6px 9px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12px;
        font-family: inherit;
        text-align: left;
        cursor: pointer;
        white-space: nowrap;
    }
    .chip-mark:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
    }
    .chip-x {
        color: var(--ai-danger, var(--b3-theme-error));
    }
    .chip-x:hover {
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
    }
    .model-empty {
        padding: 12px;
        margin-bottom: 8px;
        border: 1px dashed var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        text-align: center;
        font-size: 12px;
        color: var(--ai-muted, var(--b3-theme-on-surface));
    }
    .model-add {
        display: flex;
        gap: 6px;
        margin-top: 8px;
    }
    .model-add input {
        flex: 1;
        min-width: 0;
    }
    .model-add button {
        flex-shrink: 0;
        height: 34px;
        padding: 0 11px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-bg, var(--b3-theme-background));
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        white-space: nowrap;
    }
    .model-add button:hover:not(:disabled) {
        border-color: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-accent, var(--b3-theme-primary));
    }
    .model-add .pull {
        color: var(--ai-accent, var(--b3-theme-primary));
    }
    .model-add button:disabled {
        opacity: 0.5;
        cursor: default;
    }
    .model-tip {
        display: block;
        margin-top: 6px;
        font-size: 11.5px;
        line-height: 1.5;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
    }

    /* ---------- 底部操作栏 ---------- */
    .card-foot {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-top: 12px;
        margin-top: 8px;
        border-top: 1px solid var(--ai-line, var(--b3-border-color));
    }
    .test {
        height: 32px;
        padding: 0 14px;
        border: 1px solid var(--ai-accent, var(--b3-theme-primary));
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-accent, var(--b3-theme-primary));
        font-size: 12.5px;
        font-weight: 500;
        font-family: inherit;
        cursor: pointer;
    }
    .test:hover:not(:disabled) {
        background: var(--ai-accent-soft, rgba(128, 128, 128, 0.12));
    }
    .test:disabled {
        opacity: 0.5;
        cursor: default;
    }
    .card-del {
        height: 30px;
        padding: 0 8px;
        border: none;
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
    }
    .card-del:hover {
        color: var(--ai-danger, var(--b3-theme-error));
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
    }
    .card-del.confirm {
        background: var(--ai-danger, var(--b3-theme-error));
        color: #fff;
    }
    .res {
        margin-top: 10px;
        padding: 8px 10px;
        border-radius: var(--ai-r-sm, 6px);
        background: var(--ai-soft, var(--b3-theme-surface));
        font-size: 12px;
        line-height: 1.55;
        color: var(--ai-ink, var(--b3-theme-on-background));
        word-break: break-word;
    }
    .res.err {
        background: var(--ai-danger-soft, rgba(210, 60, 60, 0.1));
        color: var(--ai-danger, var(--b3-theme-error));
    }

    /* ---------- 对话参数 Tab ---------- */
    .params {
        display: flex;
        flex-direction: column;
        gap: 14px;
    }
    .field {
        display: block;
    }
    .field-label {
        display: block;
        margin-bottom: 6px;
        font-size: 12px;
        font-weight: 500;
        color: var(--ai-muted, var(--b3-theme-on-surface));
    }
    .field small {
        display: block;
        margin-top: 5px;
        font-size: 11.5px;
        line-height: 1.5;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
    }
    .grid3 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
    }
    .grid3 button {
        height: 32px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-sm, 6px);
        background: transparent;
        color: var(--ai-ink, var(--b3-theme-on-background));
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
    }
    .grid3 button:hover {
        background: var(--ai-soft, var(--b3-theme-surface));
    }
    .grid3 button.active {
        background: var(--ai-accent, var(--b3-theme-primary));
        border-color: var(--ai-accent, var(--b3-theme-primary));
        color: var(--ai-on-accent, var(--b3-theme-on-primary));
        font-weight: 600;
    }
    .grid2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
    }
    .checkbox {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        border: 1px solid var(--ai-line, var(--b3-border-color));
        border-radius: var(--ai-r-md, 8px);
        cursor: pointer;
    }
    .checkbox input {
        width: 16px;
        height: 16px;
        margin: 0;
        accent-color: var(--ai-accent, var(--b3-theme-primary));
    }
    .privacy-note {
        padding-top: 10px;
        border-top: 1px solid var(--ai-line, var(--b3-border-color));
        font-size: 11.5px;
        line-height: 1.55;
        color: var(--ai-muted, var(--b3-theme-on-surface));
        opacity: 0.78;
    }

    @media (pointer: coarse) {
        .model-chip {
            min-height: 44px;
        }
        .chip-pick,
        .chip-more {
            width: 36px;
            height: 36px;
        }
    }
</style>
