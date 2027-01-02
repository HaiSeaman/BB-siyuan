# 发布说明 — v1.6.0

> 这份文件记录 **v1.6.0** 正式发布的完整说明与 Release 正文。
> 英文版见 [RELEASE-v1.6.0.en.md](RELEASE-v1.6.0.en.md)。文件名固定为 `siyuan-plugin-ai-chat-v1.6.0.zip`。

---

## 一、Release 元信息

| 字段 | 值 |
|---|---|
| **Tag** | `1.6.0` |
| **Release title** | `1.6.0 — Token 用量统计、独立账本、关于详情页与在线检查更新` |
| **Asset** | `siyuan-plugin-ai-chat-v1.6.0.zip`（101.6 KB） |
| **License** | MIT License（Copyright (c) 2027 HaiSeaman） |

---

## 二、中文版本简介

**v1.6.0** 围绕「用量透明」与「项目完善」完成了一次干净实用的迭代：每条 AI 回复（含聊天与生图）右下角直接标出输入/输出/总 token；顶栏新增「用量统计」详情页，用独立小账本按日/周/月/年与模型两个维度统计全部历史开销；同时新增「关于」详情页，展示插件介绍、署名 `HaiSeaman`、MIT 开源协议与 GitHub 在线检查更新。

### 1. 消息卡片 Token 用量角标

- **位置清爽**：文本回复在「复制 / 插入笔记 / 存为新笔记」按钮同一行最右侧展示 `入 X · 出 Y · 总 Z`；生图回复在卡片右下角单独一行展示。
- **易读防挤爆**：使用等宽数字与千分位格式（如 `入 1,234 · 出 567 · 总 1,801`），窄屏自动折行靠右，不挤歪操作按钮。
- **估算兜底与明细悬停**：接口未返回真实用量时，按本地字数粗略估算并在前面标注 `~`（生图未返回用量时仅按提示词粗估输入、输出记 `0`）；鼠标悬停可查看实测/估算说明及缓存读/写、思考 token 明细。
- **历史保留**：每条回复的 `usage` 会随 `sessions.json` 一起保存，重开历史对话后右下角数值依然存在。

### 2. 「用量统计」详情页（时间 + 模型双维度）

- **顶栏小柱状图入口**：在「管理」右边、「设置」左边新增 `28px × 28px` 统计图标按钮（独立类名 `.icon-btn.stats`，不与设置齿轮冲突）。
- **独立账本 `usage.json`**：按「本地日期 + `API名 · 模型名`」累加存储，不存聊天正文。避开 `sessions.json` 的 30 条上限，删除或清空历史对话也不会丢失统计。
- **顶部全部累计总览卡**：打开即见所有有记录时间的总 token、总输入、总输出、总请求次数、今日用量、生图/估算次数与蓝紫输入输出比例条。
- **日 / 周 / 月 / 年切换明细表**：
  - `日`：近 14 天
  - `周`：近 8 周（自然周：周一至周日）
  - `月`：近 12 个月
  - `年`：全部有记录的年份（至少含今年）
  - 当 `日/周/月` 窗口外还有记录时，底部列出「本表小计」与「窗口外记录」，**最底行永远加粗显示 `总计（全部时间）`**，跨多少年都能完整累计。
- **底部「模型用量排行」**：按 `API名 · 模型名` 分开对账（避免不同 API 同名模型混淆），支持切换「当前周期 / 全部时间」，含占比、双色比例条与入/出/次数明细。
- **安全清空**：底部提供带内联二次确认的「清空统计数据」按钮。
- **全链路入账**：普通聊天、多轮 MCP 工具调用累加、生图模式以及生图模式里的「优化提示词」均计入统计。

### 3. 三家协议真实用量解析与稳定性加固

- **OpenAI 兼容**：默认携带 `stream_options: { include_usage: true }`，解析末尾 `choices: []` 的 `usage` 与缓存/思考明细；遇到不认识该参数的老旧中转站报错时（未吐字前）自动去掉重试一次；按字段覆盖，兼容将输入与输出拆在多个分片里的中转站。
- **Claude 原生**：`message_start` 与 `message_delta` 按字段覆盖更新，防止输出 token 翻倍，同时纳入 `cache_read_input_tokens` 与 `cache_creation_input_tokens`。
- **Gemini 原生**：解析 `usageMetadata`，兼容 `candidatesTokenCount` 含或不含 `thoughtsTokenCount` 两种口径，避免算重或漏算。
- **异步串写保护**：发起聊天与生图前锁定当前助手消息对象引用，防止用户停止并立刻开新对话时晚到的用量串写到新消息上。
- **合法日期与类型检查**：`recordUsage` 与 `normalizeUsageStore` 均校验真实日历日期；修复 `ChatPanel.svelte` 中 `activeHandle` 的 TypeScript 控制流窄化报错。

### 4. 「关于」详情页与 MIT 开源许可

- **顶栏 `ⓘ` 小图标入口**：位于「设置」紧右边（独立类名 `.icon-btn.about`），点击打开全高覆盖抽屉。
- **内容完整清晰**：展示插件名称、版本胶囊（统一读取 `plugin.json`）、插件详细介绍、作者署名 **`HaiSeaman`**、**MIT License** 白话开源说明与项目仓库地址 `https://github.com/HaiSeaman/BB-siyuan`。
- **检查更新与页面内醒目提示框**：点击「检查更新」通过 `fetchOnce` 请求 GitHub Releases API（带 `User-Agent` 头与 15 秒超时，避开跨域拦截）；按 SemVer 比较版本（支持 `1.10.0 > 1.2.0` 与预发布号）；结果仅以页面内醒目提示框展示（蓝色发现新版 + 纯文本摘要 / 绿色已是最新 / 灰色暂无新版 / 红色限流或网络原因）。
- **固定底栏按钮顺序**：`项目地址` → `检查更新` → `更新`（仅检测到新版本时出现，安全校验 `http/https` 后跳转最新 Release 页） → 右下角 `确认`（关闭页面）。
- **正式 MIT 开源文件**：新增根目录 `LICENSE`，并同步更新 `plugin.json` 的 `author` 与 `url`、`README.md` / `README.zh-CN.md` 许可说明及思源 S3/WebDAV 同步说明。

### 5. 文档、验证与打包

- **数据同步核查**：确认本插件全部数据（含新增 `usage.json`）均存放在思源标准目录 `data/storage/petal/siyuan-plugin-ai-chat/` 下，默认随思源自带的 S3 / WebDAV 加密同步保存，并在中英文文档中写明同步与卸载注意事项。
- **文档全量同步**：更新中英双语 `README`、`ARCHITECTURE`、`CHANGELOG`、`TESTING` 与 `RELEASE-v1.6.0`。
- **测试与检查**：
  - `npm run build` 通过（`dist/index.js 263.73 kB`、`dist/index.css 76.73 kB`）
  - `npx svelte-check --threshold error`：**0 errors, 0 warnings**
  - `npm test`：**`55` 个测试文件 / `1613` 项断言全部通过**（新增 `usage.test.mjs` 38 项、`panel-usage.test.mjs` 13 项、`about.test.mjs` 26 项、`panel-about.test.mjs` 12 项）
  - 安装包：`siyuan-plugin-ai-chat-v1.6.0.zip`（101.6 KB，`plugin.json` 位于根目录）

### 升级提示

- 直接从压缩包覆盖安装即可，现有 API 配置、模板、MCP 服务器、历史对话与图片都会保留。
- 历史旧对话未记录过 token，升级后的统计将从新对话 / 新生图开始累计。
