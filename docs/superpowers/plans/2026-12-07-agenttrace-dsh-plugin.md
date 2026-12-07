# AgentTrace DSH 插件 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 产出可发布到 DSH 插件市场的 UI 插件 bundle，常驻展示两张图（16 仓库活跃度、12 工具里程碑），并产出可直接被用户添加的市场索引 JSON。

**Architecture:** 一个独立的 workspace bundle（不修改 agenttrace 站点源码）。Host 侧 cordis.patch.yml 插入插件行；Client 侧 `window.__ModuleLoader__` 注册 React 懒组件注入既有 slot。数据为插件内静态 JSON。市场索引为 format 1 的 JSON，git 源固定到发布 commit 并用 `path:` 指向 bundle 目录，托管在公开 GitHub Pages。组件只用宿主主题 token，不用 canvas/GSAP/iframe。

**Tech Stack:** DSH Cordis bundle（package.json + cordis.patch.yml）、Client 模块（React.createElement）、宿主 `--dsw-alias-*` 主题 token。

**Spec:** `docs/superpowers/specs/2026-12-07-agenttrace-dsh-plugin-design.md`

## Global Constraints
- 用创造模式（ptc）的 `plugin_manager` 创建/安装；不在 profile 目录手改 package.json/cordis.patch.yml。
- **`engines.dsh` 必须写 `>=0.2.0 <0.3.0`。** 运行时是 `0.2.2-rc.5`（桌面应用版本 `2.0.24-next` 不参与比较）；写 `>=2.0.0` 会被 `incompatible-version` 拒装。
- **`dsh.client.platform` 是必填字段**，Web 端取 `'web'`；只写 `inject`/`immediately` 不够。
- `install_bundle` 的 target **接受绝对本地目录**（其 `invalid-spec` 提示明确列出 "absolute local directory"），不需要先 `npm pack`。
- 不替换 app root、不挂第二个应用到 body、不用 iframe 承载独立 HTML。
- 不 require 任何 `@deepseek-ai/dsh-client-*` 模块；自己写控件。
- 容器样式只用 `--dsw-alias-*` token；颜色值只用于图表语义色。
- UI 文案只写数据标签，不写叙事/客套句。
- 当前会话已挂载 `cordis_inspect_*`：可用 `Slots.listSubTree` 查 slot 与占用者、`Theme.listTokens` 枚举 `--dsw-*` token 名。已核实 `conversation.composer.dock` 存在但 `ownerProps` 为空且已有 7 个占用者，是输入框下方的环境条而非面板；过窄时退到 `sidebar.right.pane.tab` 或 `plugins.detail.section`。安装后必须实测。

## Review Focus
- 深浅主题切换后两张图是否仍可读 → Task 3 的主题 token 审查 + Task 6 运行时双主题核对。
- slot 过窄时条形图/时间线是否裁切 → Task 3 用自适应容器 + 横向滚动，Task 6 实测。
- 插件卸载后是否残留定时器/监听 → Task 3 组件无自启循环，Task 6 检查无 slot entry crash。
- 数据条数是否正确（16/12）→ Task 2 的断言。
- 文案是否混入叙事客套 → Task 3 的文案检查。

---

### Task 1: 建立 bundle 骨架与元数据

**Files:**
- Create: `agenttrace/plugin/package.json`
- Create: `agenttrace/plugin/cordis.patch.yml`
- Create: `agenttrace/plugin/locale/zh.json`
- Create: `agenttrace/plugin/locale/en.json`
- Create: `agenttrace/plugin/icon.svg`
- Create: `agenttrace/plugin/docs/DETAIL.md`

**Interfaces:**
- Consumes: DSH 模板 `templates/decoration/` 结构（package.json 的 `dsh.client` 段、patch 插入行）
- Produces: 可被 `plugin_manager install_bundle` 安装的目录 `agenttrace/plugin`

- [ ] **Step 1: 写 package.json**

声明 `name: @local/agenttrace-charts`、`private: true`、`type: module`、`exports` 含 `.` 与 `./client`、`dsh.bundle.patch: ./cordis.patch.yml`、`dsh.client` 含 `inject`/`immediately`、`files` 含所有运行时文件。

- [ ] **Step 2: 写 cordis.patch.yml**

插入一行 `id: agenttrace-charts`、`name: '@local/agenttrace-charts'`、`config: {}`，与模板唯一区别是包名。

- [ ] **Step 3: 写 locale 与元数据**

`locale/zh.json` / `en.json` 的 `meta.title`、`meta.description`、`meta.detail` 只描述"两张图：仓库活跃度与工具调用里程碑"，不写叙事句；`DETAIL.md` 列出功能、限制（依赖 slot 宽度、静态数据）。

- [ ] **Step 4: 写图标**

`icon.svg` 画一个极简条形+折线组合图标（原创 SVG，不用第三方素材），≤256KiB。

- [ ] **Step 5: 结构校验**

Run: `node -e "JSON.parse(require('fs').readFileSync('plugin/package.json'))"` 与 `node -e "JSON.parse(...locale/*.json)"`
Expected: rc=0；`grep -c 'insert' plugin/cordis.patch.yml` = 1。

### Task 2: 提取静态数据模块

**Files:**
- Create: `agenttrace/plugin/client/data.json`
- Modify（仅读取，不改）: `agenttrace/src/data/repos.generated.ts`、`agenttrace/src/data/trace.generated.ts`

**Interfaces:**
- Consumes: `repos`（16 条：**`id`、`commitCount`、`lastCommit`**）、`traceEventsFor(5)`（12 条：`id`、`title`、`at`）
- Produces: `client/data.json` = `{"repos":[...], "milestones":[...]}`

> 字段名以 `src/canvas/RepoGraph.tsx` 的 `RepoNode` 为准：是 `id` / `lastCommit` / `commitCount`，**不是** `name` / `commits`。取错字段会得到 `undefined`，16 条断言必挂。

> **12 条里有 1 条要单独决定**：`s5-molcosmos-push` 标题为「从选题到上线：一次真实的交付链」——叙事句，违反 spec「只写数据标签」；且 `at=15:38:02` 落在 `s5-m6`(15:19) 与 `s5-m7`(16:49) 之间，按 `at` 排序会插进时间线正中。**要么换成数据标签，要么剔除并声明"11 节点"**；不要原样带入。

- [ ] **Step 1: 写提取脚本**

在 `plugin/tools/extract-data.mjs` 写只读提取：正则解析两个 TS 文件的对象字面量，输出 JSON；不修改源文件。

- [ ] **Step 2: 跑提取并断言条数**

Run: `node plugin/tools/extract-data.mjs`；断言 `repos.length === 16`、`milestones.length === 12`。
Expected: `plugin/client/data.json` 生成，两个断言通过。

### Task 3: 实现两张原生图组件

**Files:**
- Create: `agenttrace/plugin/client.js`
- Create: `agenttrace/plugin/client/data.json`（Task 2 产出）

**Interfaces:**
- Consumes: `window.__ModuleLoader__`、`React`、`ctx.slots.inject/register`、Task 2 的 data.json
- Produces: 注入 slot 的组件，导出 `inject: ['slots']` 与 `apply(ctx)`

- [ ] **Step 1: 实现组件骨架**

`client.js` 按模板注册 lazy factory：id 与包名一致；`apply(ctx)` 内 `ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register(...))`；无顶层副作用。

- [ ] **Step 2: 实现仓库活跃度条形图**

16 行：左侧仓库名、右侧提交数，条形宽度按 `commits / maxCommits` 计算；容器 `overflowX: auto`，每行 `minHeight: 22px`；标签用数据原名，不加说明句；颜色从已安装页面实际可用的 `--dsw-alias-*` token 中选取（当前会话无 `cordis_inspect_query`，无法列举具体 token 名），无法核查时用 `currentColor` + 透明度，不硬编码十六进制。

- [ ] **Step 3: 实现里程碑时间线**

12 节点：按 `at` 排序，节点标题用 `title.zh`（或宿主 locale 选 en），时间用 `at.slice(11,16)`；交错上下布局，hover/点击显示完整标题；容器可横向滚动；颜色同 Step 2 的 token 规则（能查到 `--dsw-alias-*` 就用，查不到用 `currentColor`）。

- [ ] **Step 4: 文案与样式审查**

检查：组件内无"这是/一次真实/从需求到"等叙事短语；无硬编码十六进制颜色（除图标外）；无 `document.body.appendChild`；无 rAF/setInterval。

Run: `node --check plugin/client.js`

### Task 4: 安装插件（创造模式）

**Files:** 无（profile 变化由 plugin_manager 执行）

**Interfaces:**
- Consumes: Task 1–3 的 bundle 目录
- Produces: profile 中一个已启用的 `agenttrace-charts` 插件行

- [ ] **Step 1: 用创造模式的 plugin_manager 安装本地 bundle 做开发验证**

调用 `plugin_manager action: install_bundle`，target 为 `D:\ai项目（自用）\agenttrace\plugin` 的**绝对本地目录**（工具明确接受 "absolute local directory"，不需要先 `npm pack`）。这一步只验证插件本身可用；市场索引里的 git 源要等发布 commit 确定后再填（Task 5）。
Expected: 返回 `application: applied`；`restart-required` 时记录 `restartReason` 后继续；`failed` 时按 `error.code` 处理——`already-installed` 要先 `remove_bundle` 再装，`incompatible-version` 见 Global Constraints 的 `engines.dsh` 约束，**不要加版本豁免**。

- [ ] **Step 2: 验证安装结果**

调用 `plugin_manager list_bundles` / `list_plugins` 确认行存在且启用；如返回 `failed` 先诊断再继续。

### Task 5: 生成市场索引与发布物料

**Files:**
- Create: `agenttrace/public/plugin-market/index.json`（**放 `public/` 才会进 dist**；放仓库根会被 Pages 404）
- Create: `agenttrace/public/plugin-market/README.md`（用户添加索引的说明）
- Modify: `agenttrace/README.md`（顶部加「DSH 插件」小节）

**Interfaces:**
- Consumes: Task 1 的 package.json/locale/icon、发布用的 GitHub 仓库 URL 与 commit SHA
- Produces: 可被 `parseMarketIndex` 校验通过的 format 1 索引

> **托管路径已实测**：`deploy.yml` 只 `upload-pages-artifact` 了 `dist`，仓库根的 `plugin-market/` 不会进产物。`https://haomiaoyan.github.io/agenttrace/` 返回 200，而 `/agenttrace/plugin-market/index.json` 返回 **404**。放进 `public/`（`public/pipeline.html` 就是这么进 dist 的）后，URL 为 `https://haomiaoyan.github.io/agenttrace/plugin-market/index.json`。索引必须 2xx 且**不得重定向**。

- [ ] **Step 1: 写索引 JSON**

顶层 `format: 1`、`title`（LocalizedText，必填）、`description`、`metadata: { categories: {}, labels: {}, sortKeys: {} }`、`plugins: [...]`。插件条目的 `name` 必须匹配 npm 包名规则；`title`/`description` 用 LocalizedText；`icon` 用相对路径（按索引 URL 解析）或绝对 https URL；`versions[0]` 填**精确 SemVer** `version`、`publishTimestamp`（整数 Unix 秒，`[0, 10^11)`）、`source: { type: 'git', url: <canonical https repo>, commit: <40 位小写 SHA>, path: 'plugin' }`、`engines: { dsh: '>=0.2.0 <0.3.0' }`。

- [ ] **Step 2: 用 DSH 自带校验器验证索引**

调用已安装 `@deepseek-ai/dsh-plugin-market-index` 的 `parseMarketIndex(value, indexUrl)`——**第二个参数必须是绝对 URL**（相对 icon 靠它解析），Expected: 不抛 `MarketIndexError`；再调用 `marketInstallTarget(name, version)`，Expected: 返回形如 `git+https://github.com/haomiaoyan/agenttrace.git#<40-hex>&path:/plugin` 的固定 commit spec。

- [ ] **Step 3: 写用户说明**

`public/plugin-market/README.md` 写清：索引 URL、在 Discover 设置中添加索引的步骤、安装后在哪里看到两张图、版本更新方式（发新 commit + 更新索引里的 `commit`/`version`/`publishTimestamp` + 再 push；索引不指向自己的 commit）。

同时给站点根 `README.md` 顶部加「DSH 插件」小节：两张图（16 仓库活跃度、12 工具里程碑）、索引 URL、与作品集站点的关系。只加小节，不删改原有作品集内容。

### Task 6: 运行时验证与 UX 审查

**Files:** 无（验证任务）

- [ ] **Step 1: 页面验证**

用已连接的 DSH 页面（不新开浏览器，URL 从运行时上下文读，端口会变）验证。先用 `cordis_inspect_query`（`client` / `Slots` / `listSubTree`，`{"root":"conversation.composer.dock"}`）确认 slot 与占用者；`conversation.composer.dock` 的 `ownerProps` 为空且已有 7 个占用者，若过窄改注入 `sidebar.right.pane.tab` 或 `plugins.detail.section`。

可断言判据（缺一即失败）：16 个仓库名可见（含 `molcosmos`、`agenttrace`）；条形图最大值 `63`；里程碑标题可见（含 `组建选题团`、`推上 GitHub`）；控制台无 `slot entry crashed`；深浅主题切换后仍可读。

- [ ] **Step 2: UX 审查**

按 `dsh-doc` skill 的 `references/verification.md` 做一次 UX 审查（可发现性、主流程、反馈、视觉一致性）；无子 agent 时自审并声明。

- [ ] **Step 3: 修复与收尾**

修复审查发现的范围内缺陷，重新验证；报告插件位置、验证状态、未验证项。回退用 `plugin_manager` `action: remove_bundle`（target 为 bundle 包名，先 `list_bundles` 确认标识）。
