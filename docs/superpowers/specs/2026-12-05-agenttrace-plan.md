# AgentTrace — 计划草稿（Stage 2）

日期：2026-12-05
流程：plan-sds-review 八阶段（本文为 Stage 2 产出，待 Stage 3 独立审查）

## 目标（引用决策表）

独立新作品（D1），面向个人作品集/简历（D2），技术深度为主、视觉支撑。
题材：一次 AI Agent 任务的执行链，数据来自本次会话真实轨迹（D5/D9）。
呈现：滚动叙事主线 + 关键节点交互展开（D8），中英双语（D6），深浅双主题默认深色（D11）。
技术栈：React 18 + Vite 6 + TypeScript + GSAP + canvas 手绘（D3）。
部署：GitHub Pages 公开（D4），仓库 `haomiaoyan/agenttrace`（D13 命名）。
组件：Uiverse / React Bits 起步 + 本地化改造（D10）；复用 nephron 视觉基础另做题材视觉（D7）。
验收：脚本可验证（D12）：无横向溢出、WCAG 对比度、reduced-motion、60fps。
脱敏：本机路径/用户名替换为占位符，保留工具名、决策逻辑、时间顺序、hash 前缀（D14）。
可核验：每个日志节点带「查看原始记录」入口（D15）。

## 基线现状（实查，非印象）

- 远程仓库 `https://github.com/haomiaoyan/agenttrace` 存在且为空：网页 HTTP 200，标题
  `haomiaoyan/agenttrace · GitHub`，页面含 `This repository is empty` 标记；
  网页明确显示空仓库；`git ls-remote` 带代理返回 rc=0 且无输出（与空仓库一致，但此命令
  未能独立证明代理可用，见下方代理说明）。
  本地 `D:\ai项目（自用）\agenttrace` 此前不存在，Stage 2 已创建 `docs/superpowers/specs/`。
- 代理配置实况：全局 `git config --list` 无 proxy 项；代理端口 26520 有服务监听（curl 返回 400），
  但 400 不证明它是可用的 GitHub HTTP 代理。`git ls-remote` 带代理 rc=0 且无输出，正好符合空仓库，
  但空输出也可能是命令未真正联网。**结论：代理可用性标记为「待验证」，Phase 0 必须先做一次真实
  push 或带详细输出的 ls-remote 验证；若不可用，先解决网络再进入 Phase 4 部署。**
  后续 push 需在命令上显式带 `-c http.proxy=http://127.0.0.1:26520`，不依赖全局配置。
- GitHub API 未认证访问返回 403（IP `18.163.6.199` 限流），因此不依赖 API 获取仓库信息。
- 参照基线 nephron（`/d/ai项目（自用）/nephron`）：
  - `nephron/vite.config.ts:5` 设 `base: '/nephron/'` → 本项目须改为 `base: '/agenttrace/'`。
  - `nephron/src/main.tsx:3-4` 包 `ThemeProvider` 与 `LanguageProvider`；`:5-7` 引入
    `fonts.css` / `tokens.css` / `base.css` → 复用此结构。
  - `nephron/src/theme.tsx:6` 存储键 `nephron:theme`、`:15-23` `read()` 默认 `dark`（默认值在 `:22`）、
    `:28-35` 写 `document.documentElement.dataset.theme` → 本项目改键名 `agenttrace:theme`，
    默认深色行为可原样复用（满足 D11）。
  - `nephron/src/i18n/index.tsx:4` 定义 `dict`、`:5` `zh`、`:124` `en`、`:295` `useI18n()` → 复用字典模式。
  - `nephron/src/App.tsx:13-35` 顶层编排：`skip-link`（`:19-21`，a11y）、`ScrollProgress`、
    `TopBar`、七个 `<section>`、`BackToTop` → 本项目改为 8 屏（见下）。
  - `nephron/package.json`：React 18 + Vite 6 + TS 5.6；运行时依赖仅 `motion`。
    实查 `motion` 只用于 `nephron/src/rb/RubberSegment.tsx:4` 的语言切换弹簧动画，`npm run build`（`tsc --noEmit && vite build`）不依赖它。
    本项目按 D3 引入 `gsap` 承担**滚动编排与全局动效**；语言切换控件若沿用 RubberSegment 仍需 `motion`，
    或改为 GSAP 实现（Stage 5 SDS 决定）；canvas 手绘保持不引图形库。
  - `nephron/README.md`：GitHub Actions 部署 Pages；字体自托管 Inter Tight，
    中文字体由系统兜底，标题字重设 600 避开雅黑 500 降级 → 复用字体策略。
- 验收技能位于 `agent-skills/skills/verification/web-acceptance-harness/SKILL.md:10-25`：
  四层验收（类型/单元/运行时/交付），强调断言必须在实现出错时真的失败，禁止恒真断言。

## 数据来源与采集契约（D9/D14/D15，审查修订新增）

- **数据来源**：本次会话（session-8d48090e…，工作区 `D:\ai项目（自用）`）的已完成回合。
  采集在**构建期**由 `tools/collect-trace.mjs` 从会话记录 storages（`D:\dsh-home\sessions` /
  `session_projcache`）读取，抽出 8 个阶段事件，写入 `src/data/trace.generated.ts`。
  该文件纳入版本库，运行时不读会话文件；产物只含脱敏后的 `redactedSnippet`，
  `rawSnippetOriginal` **仅构建期内存存在，不写入产物、不进 git**。
- **`TraceEvent` 接口**（实现者按此签名，不得自行发明字段）：
  ```ts
  interface TraceEvent {
    id: string;              // 稳定标识，如 's2-skill-discovery'
    screen: 1|2|3|4|5|6|7|8; // 所属屏
    title: { zh: string; en: string };
    tool: string;            // 工具名，如 'ops_bash' / 'skill' / 'subagent'
    at: string;              // ISO 8601 时间，保留时序
    hashPrefix?: string;     // 仅取 SHA-256 前 8 位，不截断到更短
    redactedSnippet: string; // 已脱敏，上限 600 字符，超长截断并加 '…'
  }
  ```
- **两个真实样例事件**（来自本次会话事实）：
  1. `{ id:'s5-unlink', screen:5, tool:'ops_bash', at:'2026-11-18T17:59:00+08:00',
       redactedSnippet:'rm .claude/skills/grill-me .claude/skills/grilling  →  exit=0',
       hashPrefix:'19e66020' }`（hash 来自 `grill-me/SKILL.md` SHA-256 前 8 位）
  2. `{ id:'s2-skill-discovery', screen:2, tool:'ops_bash',
       redactedSnippet:'find ~/.dsh/profiles/desktop/node_modules -maxdepth 6 -type d -iname skills
       → 4 bundle skill dirs', hashPrefix: undefined }`
- **脱敏规则** `redact(text: string): string`（作用于所有自由文本字段，非只作用于路径）：
  1. 本机绝对路径：`D:\ai项目（自用）` → `~/workspace`；`D:\dsh-home` → `~/.dsh`；
     `D:\deepseek--harness` → `~/.dsh-install`；其它任何 `D:\...` 一律替换为 `~/path`。
  2. 用户名：`lenovo` → `<user>`。
  3. 网络地址：`18.163.6.199` → `<ip>`；`127.0.0.1:26520` → `<proxy>`。
  4. 保留：工具名、决策 ID（D1–D15）、时间顺序、hash 前缀（前 8 位）。
  5. token/凭据：任何形如 `ghp_...` / `Bearer ...` → `<redacted>`（即使本次会话未出现也实现）。
- **单测覆盖**：`redact()` 对上述 1–5 每类至少一个输入断言输出，且断言 `dist/` 产物中
  `grep` 不到 `D:\`、`lenovo`、`18.163.6.199`、`26520`。
- **D15 入口定义**：「查看原始记录」按钮展开的是 `redactedSnippet`，标签写明「已脱敏」；
  不展示 `rawSnippetOriginal`。

## 八屏结构（对应 D5 真实轨迹阶段）

| # | 屏 | 叙事内容 | 对应会话事实 | 交互 |
|---|---|---|---|---|
| 1 | 开场 | 「一次任务从需求到交付」 | 用户请求 + 决策表 | GSAP 入场、数字滚动 |
| 2 | skill 发现 | DSH 如何发现本地/全局 skill | `.agents/skills` 扫描、`grill-me → grilling` 链路 | 点击节点展开调用链（D8） |
| 3 | 工作区扫描 | 16 仓库 + 活跃度勘察事实 | 扫描命令与 commit 数 | canvas 仓库图谱可点 |
| 4 | 计划 | 15 决策表与访谈轮次 | D1–D15 决策表 | 决策卡片翻转 |
| 5 | 工具调用 | 删符号链接、hash 验证 | `rm` 两链接 + SHA-256 复核 | 日志片段「查看原始记录」（D15） |
| 6 | 审查 | 交付前闸门 / 独立审查概念 | delivery-no-pseudoblock 快照 | 闸门逐项展开 |
| 7 | 交付 | plan-sds-review 八阶段流程图：需求澄清→计划→独立审查#1→验证并修订→SDS→独立审查#2+实测校正→交接→实现 | 本八阶段流程定义（plan-sds-review SKILL.md） | 阶段流程图（画的是流程八阶段，不是屏幕八屏） |
| 8 | 尾声 | 回扣「技术深度」 | 决策表 + 可核验入口 | 主题/语言切换说明 |

## 分阶段任务

### Phase 0 — 脚手架（可回退起点）
1. `npm init` + 安装运行时 `react@18` / `react-dom@18` / `gsap`；
   开发依赖 `typescript@5.6` / `vite@6` / `@vitejs/plugin-react` / `vitest` /
   `puppeteer-core` / `@types/node`（GSAP 自带类型，无需 `@types/gsap`）。
   `package.json` 脚本：`build: tsc --noEmit && vite build`、`typecheck`、`test`、`acceptance`
   （对齐 `nephron/package.json:8,10`）。
2. `vite.config.ts` 设 `base: '/agenttrace/'`。
3. 建 `index.html`、`src/main.tsx`（ThemeProvider + LanguageProvider 包裹）、
   `src/styles/{fonts,tokens,base}.css`；从 nephron 复制
   `src/assets/fonts/inter-tight-latin.woff2`（44 kB 可变字体）与 token 变量后按题材调色。
   注意：nephron 本身**未随字体附带许可文件**，复制后须另行加入 Inter Tight 的
   SIL Open Font License 1.1 许可文本（不写"保留许可说明"）。
4. **代理前置验证**：实测 `git -c http.proxy=http://127.0.0.1:26520 -c https.proxy=http://127.0.0.1:26520
   ls-remote https://github.com/haomiaoyan/agenttrace HEAD`，要求输出含 rc 与真实响应；
   若不可用先解决网络，不进入 Phase 4。
5. 验收：`npm run build` 通过；`git init -b main`（对齐 `nephron/README.md:87` 的 main 触发 Actions）
   并提交首个 commit。

### Phase 1 — 主题与语言骨架
1. `src/theme.tsx`：键名 `agenttrace:theme`、默认 dark、`dataset.theme` 写 DOM。
2. `src/i18n/index.tsx`：`dict.zh` / `dict.en` + `useI18n()`，覆盖导航与 8 屏文案。
3. `src/App.tsx`：编排 8 个 section + `skip-link` + `ScrollProgress` + `TopBar` + `BackToTop`。
4. 组件来源（D10）：从 Uiverse/React Bits 挑开关、语言切换、导航、回到顶部，本地化为 TS 组件。
5. 验收：类型检查通过；切主题/语言 DOM 属性与文案正确。

### Phase 2 — canvas / GSAP 动效层
1. `src/canvas/`：日志节点图、仓库图谱、阶段流程图的逐帧绘制（无图形库）。
2. GSAP ScrollTrigger 驱动入场、数字滚动、节点高亮；canvas 用单一 `requestAnimationFrame`
   循环，GSAP 只驱动状态不直接绘制，避免双循环冲突。
3. **reduced-motion 降级契约**（对齐 `SKILL.md:102`）：
   - 用 `gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', ...)` 注册动画；
     reduce 分支不注册任何 timeline，已有 timeline 走 `kill()`。
   - canvas 在 reduce 下**不调度 rAF**，直接绘制静态终态；DOM CSS animation 由
     `@media (prefers-reduced-motion: reduce)` 统一禁用。
   - 验收用独立 page + `emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}])`，
     不复用主流程 page。
4. 验收：帧率判据明确为 rAF 中位间隔 ≤16.7 ms（≈60fps），弃前 1 s 热身
   （对齐 `SKILL.md:93`；skill 表格中的 ≤33 ms 实为 ≥30fps，本项目按 D12 取 60fps 档）；
   采样不少于 120 帧，因 60Hz 下中位天然贴近 16.7 ms，允许 ≤5% 帧超过 20 ms 作为抖动容错，
   但中位必须 ≤16.7 ms；reduced-motion 静态；无横向溢出。

### Phase 3 — 真实日志数据与脱敏（D9/D14/D15）
1. `tools/collect-trace.mjs` 从本次会话 storages 构建期采集，生成 `src/data/trace.generated.ts`，
   按上文 `TraceEvent` 接口；`rawSnippetOriginal` 不进产物、不进 git。
2. 脱敏规则写成纯函数 `redact(text: string): string`，按上文 5 条规则作用所有字段。
3. 单测：`redact()` 对路径/用户名/IP/端口/token 每类至少一个输入断言输出（非快照），
   并对 `dist/` 产物 grep 断言无 `D:\`、`lenovo`、`18.163.6.199`、`26520`。
4. 每个节点「查看原始记录」按钮展开 `redactedSnippet`，标签写明「已脱敏」（D15 定义）。
5. 验收：单测通过；产物 grep 干净。

### Phase 4 — 验收脚本与部署（D12/D4）
1. 写 `tools/acceptance.mjs`（puppeteer-core，参照 web-acceptance-harness），
   先满足 `SKILL.md:29-42` 启动三前提：静态服显式绑 IPv4、TEMP/TMP 指项目内、
   浏览器从系统查找且找不到时 SKIP 而非 FAIL；按 `:95-103` 做**全部五项**状态隔离：
   reduced-motion 独立 page + `emulateMediaFeatures`、触摸模拟独立浏览器进程（CDP 不可逆）、
   持久化验证新开 page、截图坐标 `clip.y += scrollY`（boundingBox 视口坐标 vs screenshot 页面坐标）、
   断言前显式 `scrollTo(0, 0)`（同 URL goto 会恢复滚动位置）。
2. 断言覆盖：横向溢出用 `setViewportSettled`（`SKILL.md:54-82`，双 rAF + 400 ms + 轮询 20 次，
   多视口×多主题全组合）；对比度正文 ≥4.5 / 大字 ≥3.0 两主题各算（`SKILL.md:89`）；
   帧率中位 ≤16.7 ms（`SKILL.md:93`）；reduced-motion 静态；主题/语言切换、节点展开。
3. **反例验证**（`SKILL.md:44-52,125-132`）：每类断言注入一个已知破坏
   （如故意造横向溢出元素、故意降低对比度），确认断言真的 FAIL；
   实测数值写入 `.tmp/verify-report.json`，detail 字段写实测值，禁止恒真。
4. GitHub Actions：构建后发布 Pages（参照 nephron README，main 分支触发）。
5. 验收：`node tools/acceptance.mjs` 全绿；`npm run build` 通过；push 后 Pages 可访问。

## 验收标准（总）

- `npm run build` 通过（含 `tsc --noEmit`）。
- 验收脚本四层断言全绿，反例验证报告 `.tmp/verify-report.json` 存在且每条断言在故意破坏时 FAIL。
- 无横向溢出（多视口×多主题，setViewportSettled）；正文对比度 ≥4.5 / 大字 ≥3.0，两主题各算；
  reduced-motion 独立 page 静态；帧率 rAF 中位 ≤16.7 ms（≈60fps，弃前 1 s 热身）。
- 日志数据脱敏单测覆盖路径/用户名/IP/端口/token；产物 grep 不到敏感串。
- 公开 Pages URL 可访问，中英切换、主题切换、节点展开均可用。

## 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 代理可用性未证实（curl 400 仅证明有服务） | 无法部署 | Phase 0 前置真实 ls-remote/push 验证；不可用先解决网络；push 显式带 `-c http.proxy=...` |
| GSAP ScrollTrigger 与 canvas 重绘冲突 | 掉帧 | 动画只驱动状态，canvas 用 requestAnimationFrame 单一循环 |
| 脱敏遗漏本机路径 | 隐私泄漏 | `redact()` 纯函数 + 单测 + 产物 grep 三层检查 |
| 验收脚本恒真 | 虚假绿 | 每个断言配一个「故意破坏」反例验证其会失败 |
| 日志数据映射工作量大 | 延期 | 先做 3 个节点的完整链路，验证后再铺开 |

## 不在范围内（防止范围蔓延）

- 不做后端、不做登录、不做数据库。
- 不收录除本次会话外的历史会话数据（D9 限定）。
- 不引 GSAP 之外的动画/图形库（D3）。
- 不做作品集聚合站（D1）。
- 不在本阶段实现代码：Stage 2 只产计划，须经 Stage 3 审查、Stage 5 SDS、Stage 6 实测后，
  由新会话执行（Stage 8）。
