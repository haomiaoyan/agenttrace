# AgentTrace — Software Design Specification (Stage 5)

日期：2026-12-05
状态：待 Stage 6 审查与实测校正；本 SDS 依据已审查的 Stage 2 计划（195 行）编写。
读者：从未见过本代码库的实施者。遇到 SDS 与代码冲突时，**代码优先**。

---

## 1. Goal and scope

**一句话目标**：做一个公开可访问的滚动叙事网站，用一次真实 AI Agent 任务（本次会话）的执行链作为题材，向招聘方展示实施者理解 agent 工程（skill 发现、工作区隔离、工具调用、审查、交付）的技术深度。

### 1.1 决策表（来自 /grill-me 访谈，全文引用）

| ID | 决策值 | 理由（摘自访谈） |
|---|---|---|
| D1 | 独立新作品，不是作品集聚合站 | 用户明确选"全新的" |
| D2 | 技术深度为主、视觉表现为支撑 | 面向个人作品集/简历 |
| D3 | React 18 + Vite 6 + TypeScript + GSAP + canvas 手绘；不引 GSAP 之外的图形库 | 用户修正：可使用 GSAP；沿用 React/Vite/TS |
| D4 | GitHub Pages 公开部署 | 与现有项目一致 |
| D5 | 题材：一次 AI Agent 任务的执行链 | 用户选 (a)，非科学题材、非机制解剖 |
| D6 | 中英双语 | 同 nephron |
| D7 | 复用 nephron 视觉基础，另做题材视觉 | 用户确认 |
| D8 | 滚动叙事主线 + 关键节点交互展开 | 线性会抹平 subagent 并行/审查往返 |
| D9 | 数据取自本次会话真实轨迹 | 用户选 (a)，素材现成可核验 |
| D10 | Uiverse / React Bits 组件起步 + 本地化改造 | 与 nephron 做法一致 |
| D11 | 深浅双主题，默认深色 | 技术题材配工程气质 |
| D12 | 脚本可验证验收：无横向溢出、WCAG 对比度、reduced-motion、60fps | 用户选"是" |
| D13 | 仓库名 `agenttrace`，中文标题「一次 Agent 任务的完整轨迹」 | 用户确认 |
| D14 | 日志统一脱敏：路径/用户名占位，保留工具名/逻辑/顺序/hash 前缀 | 公开部署必需 |
| D15 | 每个日志节点带「查看原始记录」可核验入口 | 让"真实数据"可核验 |

### 1.2 明确不做什么

- 不做后端、登录、数据库、评论系统。
- 不收录本次会话以外的历史会话数据（D9 边界）。
- 不引入 GSAP 之外的动画/图形库（D3 边界）；canvas 手绘不引图形库。
  **唯一例外**：若沿用 nephron 的 RubberSegment 语言切换控件，可保留 `motion` 依赖
  （约 60 kB gzip，`nephron/README.md:14` 实测）；这是 D3 明确允许的单一例外，
  除此之外不引入任何动画库。
- 不做作品集聚合站（D1 边界）。
- 不在原始日志中保留或展示任何本机绝对路径、用户名、IP、端口、token（D14）。
- 不把 `rawSnippetOriginal` 写入产物或 git（D14/D15）。
- 不声称"观感好""不卡顿"作为验收结论——只报脚本可判定的数值（D12）。

---

## 2. Current-state analysis

### 2.1 项目基线（全部实测，非估算）

| 项 | 实测值 | 来源 |
|---|---|---|
| 本地 `agenttrace` 目录 | 新建，Stage 2 仅含 `docs/superpowers/specs/` 下 2 个 md | `find agenttrace` |
| 远程仓库 | 网页 HTTP 200、标题 `haomiaoyan/agenttrace · GitHub`、页面含 `This repository is empty` | 该 HTTP 200 来自本机直接发起的 HTTPS 请求（经端口 26520 转发），仅说明**当时拿到了页面**；**不能据此认定 26520 是稳定的 GitHub 代理**，其可用性待 Phase 0 实测 |
| 代理 26520 | 有服务监听（curl 400），但**未证实可作为 GitHub HTTP 代理** | 本机 curl 实测 |
| git 全局 proxy | 无 proxy 项 | `git config --global --list` 实读 |
| GitHub API | 未认证 403（IP `18.163.6.199` 限流） | curl 实测，故不依赖 API |
| 参照项目 nephron | 55 个 src 文件、11 个 section tsx（7 屏组件 + 4 个 Flow 子组件）、i18n 字典 zh 103 条 + en 103 条 = 206 条（229 是 `grep -c "'"` 的命中行数，非条目数、非字符数） | `find` / `grep -c` 实测 |
| 字体 | `inter-tight-latin.woff2` = **44,872 字节** | `stat -c%s` 实测 |
| nephron 许可 | **无字体许可文件**；`find nephron -iname 'OFL*'` 无结果，`grep -i 'OFL\|SIL Open Font'` 无命中 | 实测 |

### 2.2 约束的代码证据（file:line 全部经两轮审查核对）

- `nephron/vite.config.ts:5` = `base: '/nephron/'` → 本项目必须 `base: '/agenttrace/'`（GitHub Pages 子路径）。
- `nephron/src/main.tsx:3-4` 包 `ThemeProvider`/`LanguageProvider`；`:5-7` 引入 `fonts.css`/`tokens.css`/`base.css` → 复用入口结构。
- `nephron/src/theme.tsx:6` `STORAGE_KEY = 'nephron:theme'`；`:15-23` `read()`，默认值在 `:22` `return 'dark'`；`:28-35` 写 `document.documentElement.dataset.theme` → 本项目改键名 `agenttrace:theme`，默认深色照搬。
- `nephron/src/i18n/index.tsx:4` `dict`、`:5` `zh`、`:124` `en`、`:295` `useI18n()` → 复用字典模式，不引入 i18n 库。
- `nephron/src/App.tsx:13-35` 顶层编排：skip-link（`:19-21`）、ScrollProgress、TopBar、7 个 section、BackToTop → 本项目改 8 屏。
- `nephron/package.json:8` `build: tsc --noEmit && vite build`；`:10` `typecheck` → 本项目沿用脚本形态。
- `nephron/package.json:12-16` 运行时依赖为 `motion` + `react` + `react-dom`，其中**唯一非 React 运行时依赖是 `motion`**；`nephron/src/rb/RubberSegment.tsx:4` 是唯一 `motion/react` import（语言切换弹簧动画）→ 本项目 D3 用 GSAP；若沿用 RubberSegment 保留 `motion`（§1.2 单一例外），否则 GSAP 重写语言切换（见 §8 开放问题）。
- `nephron/README.md:87` 推送 main 触发 deploy.yml → 本项目 `git init -b main`。
- `agent-skills/skills/verification/web-acceptance-harness/SKILL.md`：
  - `:29-42` 启动三前提；`:44-52` 恒真断言三形态；`:54-82` setViewportSettled；
  - `:89` 对比度正文 ≥4.5 / 大字 ≥3.0 两主题各算；`:93` 帧率中位 ≤33 ms（实测 16.7 ms ≈ 60fps）、弃前 1 s；
  - `:95-103` 五个状态隔离陷阱；`:125-132` 报告落 `.tmp/verify-report.json`、detail 写实测值。

### 2.3 被拒绝的方案（防止实施者"改良"回陷阱）

| 被拒方案 | 拒绝理由（证据） |
|---|---|
| 纯线性滚动、无交互展开 | D8：会抹平并行与审查往返，正是技术深度所在 |
| 用 GSAP 直接绘制 canvas 每帧 | 双 rAF 循环冲突；SDS §4.4 规定 GSAP 只驱动状态、canvas 单一 rAF 循环 |
| 把原始日志片段（含路径）直接展示 | D14：公开仓库会泄漏本机路径/用户名/IP |
| 只测 dev 环境、不测构建产物 | skill §四层验收：构建产物可构建是独立一层 |
| 用 GitHub API 探测仓库 | 实测 403 限流，不可靠 |
| 依赖全局 git proxy 配置 | 实测无全局 proxy 项；必须在命令上显式带 `-c` |
| 从 nephron 复制字体并写"保留许可说明" | 实测 nephron 无许可文件；必须另加 SIL OFL 1.1 文本 |

---

## 3. Architecture

### 3.1 文件清单（精确路径）

**新建**：
```
agenttrace/
  package.json                        # 脚本 build/typecheck/test/acceptance
  vite.config.ts                      # base:'/agenttrace/'
  index.html
  tsconfig.json
  .github/workflows/deploy.yml        # main 触发 Pages
  src/
    main.tsx                          # ThemeProvider + LanguageProvider
    App.tsx                           # 8 屏编排 + skip-link/progress/topbar/backtotop
    theme.tsx                         # agenttrace:theme，默认 dark
    i18n/index.tsx                    # dict.zh/dict.en + useI18n()
    styles/{fonts,tokens,base}.css
    assets/fonts/inter-tight-latin.woff2   # 从 nephron 复制，44,872 字节
    FONT-LICENSE.txt                  # SIL OFL 1.1 全文（另行加入）
    components/{TopBar,ScrollProgress,BackToTop,ThemeSwitch,LangSwitch}.tsx + .css
    canvas/{TraceGraph,RepoGraph,StageFlow}.tsx   # 手绘 canvas
    data/trace.types.ts               # 手写共享契约：TraceEvent 接口（Batch 0）
    data/trace.generated.ts           # 构建期生成，脱敏后，import type from trace.types
    lib/{redact,useReducedMotion,gsapSetup,frameLoop}.ts   # frameLoop 为全局唯一 rAF 调度器
  tools/
    collect-trace.mjs                 # 构建期采集器
    acceptance.mjs                    # puppeteer-core 验收
  tests/redact.test.ts
  docs/superpowers/specs/
    2026-12-05-agenttrace-plan.md     # 已存在
    2026-12-05-agenttrace-sds.md      # 本文
```

**不修改**：nephron 及工作区其他任何项目；远程 `agenttrace` 仓库（Stage 8 才 push）。

### 3.2 模块依赖图

```
main.tsx ──> theme.tsx ──> html[data-theme]
     └────> i18n/index.tsx ──> useI18n()
App.tsx ──> components/* ──> theme/i18n
     └────> sections/* (8) ──> canvas/* ──> lib/frameLoop（唯一 rAF）+ lib/gsapSetup + lib/useReducedMotion
sections/5 ──> data/trace.generated.ts ──> lib/redact (构建期已应用)
tools/collect-trace.mjs ──(生成)──> data/trace.generated.ts
tools/acceptance.mjs ──(读取)──> dist/ + .tmp/verify-report.json
```

### 3.3 看起来该改但不改的文件

- `nephron/**`：仅作为参照，不改一字。
- `package-lock.json`：由 npm 生成，不手写。
- `src/data/trace.generated.ts`：由采集器生成，不手写；`TraceEvent` 类型在
  `src/data/trace.types.ts` **手写**，二者不冲突。

---

## 4. Detailed design

### 4.1 theme.tsx — 主题状态

- **职责**：管理深浅主题，默认深色，写 DOM 属性供 CSS 变量切换。
- **为何存在**：D11 要求双主题默认深色；无它则主题无法持久化。
- **接口**：
  ```ts
  export type Theme = 'dark' | 'light';
  export function ThemeProvider({ children }: { children: React.ReactNode }): JSX.Element;
  export function useTheme(): { theme: Theme; toggle: () => void };
  ```
- **行为规格**：

  | 项 | 值 |
  |---|---|
  | 存储键 | `agenttrace:theme` |
  | 默认值 | `dark`（读取 localStorage 失败或非法值时） |
  | DOM 写入 | `document.documentElement.dataset.theme = theme` |
  | 持久化 | `localStorage.setItem(key, theme)`，异常吞掉 |

- **为何这样**：照搬 `nephron/src/theme.tsx:6,15-23,28-35` 已验证行为，只换键名。

### 4.2 i18n/index.tsx — 双语字典

- **职责**：中英文字典与 `useI18n()` hook。
- **为何存在**：D6 要求双语；字典模式无运行时依赖，nephron 已验证。
- **接口**：
  ```ts
  export const dict: { zh: Record<string, string>; en: Record<string, string> };
  export function useI18n(): { lang: 'zh' | 'en'; t: (key: string) => string; setLang: (l: 'zh'|'en') => void };
  ```
- **行为规格**：

  | 项 | 值 |
  |---|---|
  | 支持语言 | `zh`、`en` 两种 |
  | 回退 | 缺 key 时返回 key 本身（便于发现漏翻） |
  | 字典规模 | 覆盖导航 + 8 屏文案（实测 nephron 为 zh 103 + en 103 条，本项目同量级） |

- **为何这样**：`nephron/src/i18n/index.tsx:4,124,295` 的结构经两轮审查确认。

### 4.3 lib/redact.ts — 脱敏纯函数

- **职责**：把任意自由文本中的本机敏感信息替换为占位符。
- **为何存在**：D14；公开仓库不得泄漏路径/用户名/IP/端口/token。
- **接口**：
  ```ts
  export function redact(text: string): string;
  ```
- **行为规格**（规则顺序敏感，先具体后通用）：

  | 规则 | 输入样例 | 输出 |
  |---|---|---|
  | `D:\ai项目（自用）` | `D:\ai项目（自用）\agenttrace` | `~/workspace/agenttrace` |
  | `D:\dsh-home` | `D:\dsh-home\storages` | `~/.dsh/storages` |
  | `D:\deepseek--harness` | `D:\deepseek--harness\resources` | `~/.dsh-install/resources` |
  | 其它 `D:\...` | `D:\Other\path` | `~/path` |
  | 用户名 | `lenovo` | `<user>` |
  | 代理完整串（先于裸端口与 IP） | `127.0.0.1:26520` | `<proxy>` |
  | 裸代理端口 | `26520`（独立出现时） | `<proxy>` |
  | IP（字面量） | `18.163.6.199` | `<ip>` |
  | token | `ghp_xxx` / `Bearer xxx` | `<redacted>` |
  | 保留 | 工具名、D1–D15、时间顺序、hash 前 8 位 | 原样 |

- **实现注记**：规则用有序正则数组实现，顺序即上表顺序（先具体后通用）：
  **代理端口完整串 `127.0.0.1:26520` 必须排在 IP 规则之前**；IP 规则按字面量 `18.163.6.199`
  匹配（不是泛化 IPv4 正则，故不会误伤 `127.0.0.1`）。每条规则配单测；
  `redact()` 是纯函数，无副作用。
- **为何这样**：Stage 3 第二轮审查指出只处理 path 不够，改为统一处理所有文本字段。

### 4.4 canvas 与 GSAP 动效层

- **职责**：绘制日志节点图、仓库图谱、阶段流程图；GSAP 负责入场与节点高亮。
- **为何存在**：D3/D8；静态文字无法表达并行与审查往返。

#### 4.4.1 八屏结构（D8 具体契约，源自已审查计划第 88–99 行，原 SDS 遗漏，本次补齐）

| # | 屏 | 叙事内容 | 对应会话事实 | 交互 | 使用模块 |
|---|---|---|---|---|---|
| 1 | 开场 | 一次任务从需求到交付 | 用户请求 + 决策表 | GSAP 入场、数字滚动 | setupScrollAnimations |
| 2 | skill 发现 | DSH 如何发现本地/全局 skill | `.agents/skills` 扫描、`grill-me → grilling` 链路 | 点击节点展开调用链 | startTraceGraph |
| 3 | 工作区扫描 | 16 仓库 + 活跃度 | 扫描命令与 commit 数 | canvas 仓库图谱可点 | startRepoGraph |
| 4 | 计划 | 15 决策表与访谈轮次 | D1–D15 决策表 | 决策卡片翻转 | setupScrollAnimations |
| 5 | 工具调用 | 删符号链接、hash 验证 | `rm` 两链接 + SHA-256 复核 | 日志片段「查看原始记录」 | startTraceGraph |
| 6 | 审查 | 交付前闸门 / 独立审查 | delivery-no-pseudoblock 快照 | 闸门逐项展开 | startTraceGraph |
| 7 | 交付 | plan-sds-review 八阶段流程图（需求澄清→计划→独立审查#1→验证并修订→SDS→独立审查#2+实测校正→交接→实现） | 本八阶段流程定义 | 阶段流程图 | startStageFlow |
| 8 | 尾声 | 回扣「技术深度」 | 决策表 + 可核验入口 | 主题/语言切换说明 | setupScrollAnimations |

#### 4.4.2 精确接口（四个缺失模块与共享帧循环，本次补齐）

```ts
// lib/frameLoop.ts — 全局唯一 rAF 调度器，所有 canvas 模块必须经它绘制
export function subscribeFrame(cb: (now: number) => void): () => void;  // 返回退订；最后一个订阅者退订时停 rAF

// lib/useReducedMotion.ts
export function useReducedMotion(): boolean;  // 订阅 matchMedia('(prefers-reduced-motion: reduce)')，返回当前状态

// lib/gsapSetup.ts
export function setupScrollAnimations(root: HTMLElement): () => void;
// 内部 const mm = gsap.matchMedia(); mm.add('(prefers-reduced-motion: no-preference)', ...);
// 返回 () => mm.revert()：revert 所有 matchMedia context，并 kill 其创建的 timeline/ScrollTrigger

// canvas/TraceGraph.tsx
export function startTraceGraph(canvas: HTMLCanvasElement, events: TraceEvent[], opts?: { reduced?: boolean }): () => void;
// 返回清理：退订 frameLoop、解绑 resize/scroll、mm.revert 由 gsapSetup 统一负责

// canvas/RepoGraph.tsx
export function startRepoGraph(canvas: HTMLCanvasElement, repos: RepoNode[], opts?: { reduced?: boolean }): () => void;
// RepoNode = { id: string; lastCommit: string; commitCount: number }; 返回清理同上

// canvas/StageFlow.tsx
export function startStageFlow(canvas: HTMLCanvasElement, stages: StageNode[], opts?: { reduced?: boolean }): () => void;
// StageNode = { id: string; label: { zh: string; en: string } }; 返回清理同上
```

- **行为规格**：

  | 项 | 值 |
  |---|---|
  | rAF 循环 | **唯一**由 `subscribeFrame` 持有；三个 canvas 模块只订阅不自启 rAF（Stage 6a 强制机制） |
  | 帧率判据 | rAF 中位间隔 ≤16.7 ms（≈60fps），弃前 1 s 热身，采样 ≥120 帧，≤5% 帧可超 20 ms |
  | reduced-motion | `gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', ...)`；reduce 分支不注册 timeline；canvas 不订阅 frameLoop，绘制静态终态；CSS `@media` 禁用 animation |
  | 清理 | `setupScrollAnimations` 返回 `() => mm.revert()`（GSAP 官方 teardown，覆盖 kill timeline + 解绑 matchMedia 监听）；canvas 返回函数退订 frameLoop 并解绑 resize/scroll |

- **为何这样**：Stage 6a 审查指出 kill-only 不足以清理 matchMedia、"全局唯一 rAF"若无共享调度器就无强制机制，故引入 `mm.revert()` 与 `subscribeFrame`。

### 4.5 data/trace.generated.ts — 真实轨迹数据

- **职责**：承载 8 个阶段的脱敏事件，供页面渲染。
- **为何存在**：D9/D15；数据必须真实且可核验。
- **接口**：
  ```ts
  export interface TraceEvent {
    id: string;
    screen: 1|2|3|4|5|6|7|8;
    title: { zh: string; en: string };
    tool: string;
    at: string;               // ISO 8601
    hashPrefix?: string;      // SHA-256 前 8 位
    redactedSnippet: string;  // ≤600 字符，超长截断加 '…'
  }
  export const traceEvents: TraceEvent[];
  ```
- **行为规格**：

  | 项 | 值 |
  |---|---|
  | 事件数 | 8（每屏一个） |
  | 采集时机 | 构建期，由 `tools/collect-trace.mjs` 写文件 |
  | 原始片段 | `rawSnippetOriginal` 仅构建期内存，不写产物、不进 git |
  | 展示片段 | `redactedSnippet`，已过 `redact()`，按钮标签「已脱敏」 |

- **两个真实样例**（来自本次会话，hash 经 `sha256sum` 实测）：

  ```ts
  { id: 's5-unlink', screen: 5, tool: 'ops_bash',
    at: '2026-11-18T17:59:00+08:00',
    title: { zh: '删除重复链接', en: 'Removing duplicate links' },
    redactedSnippet: 'rm .claude/skills/grill-me .claude/skills/grilling  →  exit=0',
    hashPrefix: '19e66020' }
  { id: 's2-skill-discovery', screen: 2, tool: 'ops_bash',
    at: '2026-11-18T17:26:35+08:00',
    title: { zh: 'Skill 发现', en: 'Skill discovery' },
    redactedSnippet: 'find ~/.dsh/profiles/desktop/node_modules -maxdepth 6 -type d -iname skills → 4 bundle skill dirs' }
  ```

- **为何这样**：Stage 3 第一轮审查要求数据契约；Stage 3 第二轮与 Stage 6b 实测确认样例 1 hash 正确。

### 4.6 tools/acceptance.mjs — 验收脚本

- **职责**：以脚本判定 D12 的四类验收，并自证断言非恒真。
- **为何存在**：D12；"观感好"不是验收标准。
- **接口**：`node tools/acceptance.mjs`，退出码 0 = 全绿；报告写 `.tmp/verify-report.json`。
- **行为规格**：

  | 项 | 判据 |
  |---|---|
  | 启动前提 | 静态服显式绑 IPv4；TEMP/TMP 指项目内；浏览器找不到时 SKIP 而非 FAIL |
  | 横向溢出 | `setViewportSettled`（双 rAF + 400 ms + 轮询 20 次），视口 375/768/1280 px × 双主题全组合，scrollWidth ≤ clientWidth +1 px |
  | 对比度 | 正文 ≥4.5（font-size <24px 且非 bold）、大字 ≥3.0（font-size ≥24px 或 ≥18.66px 且 bold），深浅两主题各算一遍 |
  | 帧率 | rAF 中位 ≤16.7 ms，弃前 1 s，采样 ≥120 帧，≤5% 帧可超 20 ms（同 §4.4/§6.2/§7） |
  | reduced-motion | 独立 page + `emulateMediaFeatures`，确认无动画、静态终态 |
  | 五陷阱 | 全部五项（见 §2.2 skill 引文） |
  | 反例验证 | 每类断言注入已知破坏，确认 FAIL；实测数值写 detail 字段 |
  | 报告 | `.tmp/verify-report.json`，含每断言 pass/fail 与实测 detail |

- **为何这样**：Stage 3 第二轮审查要求补齐五项状态隔离陷阱；恒真断言是验收技能明令禁止的。

### 4.7 components/* — UI 组件本地化

- **职责**：导航、语言切换、主题切换、回到顶部、滚动进度。
- **为何存在**：D10；从 Uiverse / React Bits 起步，本地化为 TS 组件。
- **接口**（精确 props，Stage 6a 审查要求）：
  ```ts
  export function TopBar(props: { sections: { id: string; label: string }[]; activeId: string }): JSX.Element;
  export function ScrollProgress(props: { className?: string }): JSX.Element;
  export function BackToTop(props: { className?: string }): JSX.Element;
  export function ThemeSwitch(props: { theme: 'dark'|'light'; onToggle: () => void }): JSX.Element;
  export function LangSwitch(props: { lang: 'zh'|'en'; onChange: (l: 'zh'|'en') => void }): JSX.Element;
  export function RawSnippetButton(props: { snippet: string; label: string }): JSX.Element;
  ```
  D15 的「查看原始记录」由 `RawSnippetButton` 实现（Stage 6a 审查补齐）：展开显示 `snippet`
  （已脱敏的 `redactedSnippet`），`label` 含「已脱敏」字样；不接收 `rawSnippetOriginal`。
- **行为规格**：语言切换若沿用 RubberSegment 需保留 `motion` 依赖（约 60 kB gzip，nephron README 实测）；若 GSAP 重写则去除。见 §8。
- **为何这样**：nephron 已验证组件来源可靠，避免从零手写。

---

## 5. Delivery batches

| Batch | Contents（§4 小节） | Tag |
|---|---|---|
| 0 | §3.1 脚手架 + `src/data/trace.types.ts` 手写 `TraceEvent` 接口（共享契约）+ §2 代理前置验证 + 字体与许可 | `v0.0.0-scaffold` |
| 1 | §4.1 theme + §4.2 i18n + §4.7 components（含 §4.4.1 八屏所需的 TopBar 等）+ App 8 屏骨架 | `v0.1.0-shell` |
| 2 | §4.4 canvas/GSAP + reduced-motion 契约（依赖 Batch 0 的 TraceEvent 类型，可独立 typecheck） | `v0.2.0-motion` |
| 3 | §4.3 redact + §4.5 的 `traceEvents` 数据与 `tools/collect-trace.mjs` + 单测 | `v0.3.0-trace` |
| 4 | §4.6 acceptance + deploy.yml + 反例验证 | `v0.4.0-acceptance` |

规则：每批独立可部署、可回退（git tag）；**同一小节可跨批，但每小节的每个交付物恰在一批**
（§4.5 的类型在 Batch 0、数据在 Batch 3；§4.4.1 八屏契约在 Batch 1 骨架中落地、§4.4.2 动效在 Batch 2）；
批次顺序即依赖顺序。

---

## 6. Acceptance criteria

### 6.1 Must pass（脚本可判定）

- `npm run build`（含 `tsc --noEmit`）退出码 0。
- `npm test` 退出码 0，`redact()` 五类规则各有断言。
- `node tools/acceptance.mjs` 退出码 0，`.tmp/verify-report.json` 存在且每条断言有实测 detail。
- `grep -rnE 'D:\\|lenovo|18\.163\.6\.199|26520|ghp_[A-Za-z0-9]+|Bearer ' dist/` 无命中。
  必须用 `-E` 且点号转义；BRE 的 `\|` 会漏掉路径/用户名（已实测：原模式只匹配 IP 与端口，
  是假阴性，泄漏产物会通过）。pattern 含裸端口 `26520`（覆盖 `redact()` 后残留的裸端口）
  与 token 两种形态（覆盖 §1.2 禁止的 token 泄漏）。`acceptance.mjs` 另做 positive control：
  向 **`dist/` 内**的临时文件植入上述**六类**敏感串，确认该模式全部命中，否则验收本身 FAIL。
- 反例验证：每类断言在故意破坏时 FAIL，报告记录。

### 6.2 Tool target（数值，来自实测）

| 项 | 目标 | 来源 |
|---|---|---|
| 横向溢出 | scrollWidth ≤ clientWidth +1 px；视口固定为 375 / 768 / 1280 px × 双主题（多视口定义） | skill §54-82 |
| 对比度正文 | ≥4.5；正文 = font-size <24px 且非 bold | skill §89 |
| 对比度大字 | ≥3.0；大字 = font-size ≥24px 或 ≥18.66px 且 bold（WCAG 定义） | skill §89 |
| 帧率中位 | ≤16.7 ms（≈60fps），弃前 1 s，采样 ≥120 帧，≤5% 帧可超 20 ms | skill §93 + D12 收严 |
| 字体资产 | 44,872 字节为资产身份核对（复制一致性），非验收目标 | §2.1 stat 实测 |

### 6.3 Explicitly not promised

- 不承诺"观感好""不卡顿"这类主观结论；只报数值。
- 不承诺 iOS Safari / 旧版 Edge 兼容（仅测现代 Chromium）。
- 不承诺离线可用（字体本地，但页面部署在 Pages）。
- 不承诺日志数据覆盖本次会话之外的任何事件。

---

## 7. Risks and mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| 代理不可用导致 push 失败 | 中（curl 400 未证实） | Phase 0 前置真实 ls-remote/push 验证；不可用先解决网络 |
| GSAP 与 canvas 双循环掉帧 | 中 | GSAP 只写状态，canvas 单一 rAF；§4.4 契约 |
| reduced-motion 下仍有动画 | 中 | gsap.matchMedia + canvas 不调度 rAF + CSS @media 三层；独立 page 验收 |
| 脱敏遗漏导致隐私泄漏 | 低（已定义规则） | redact() 纯函数 + 单测 + dist grep 三层 |
| 验收脚本恒真 | 中 | 每类断言反例注入 FAIL + 报告落文件 |
| 字体无许可资产 | 中（nephron 无许可文件） | 复制时另加 SIL OFL 1.1 全文（§3.1 FONT-LICENSE.txt） |
| 60fps 判据无余量抖动 | 中 | 弃前 1 s 热身、采样 ≥120 帧、中位 ≤16.7 ms、≤5% 帧超 20 ms 容错（与 §4.4/§4.6/§6.2 一致） |

---

## 8. Open questions

| 问题 | 实施者默认假设（未获用户答复时） |
|---|---|
| 语言切换是否沿用 RubberSegment（需 `motion`） | 默认**沿用**，保留 `motion` 依赖（与 nephron 一致）；若用户后续要求零 motion 依赖，再用 GSAP 重写 |
| 8 屏具体文案 | 实施者按决策表与真实事件撰写，双语；用户可在评审时改 |
| hash 前缀长度 | 默认 8 字符（样例 `19e66020` 即 8 位） |
| 部署域名 | `https://haomiaoyan.github.io/agenttrace/`（D13） |

---

## 9. References

- 本次会话真实轨迹（工作区 `D:\ai项目（自用）`，session-8d48090e…）。
- 参照实现：`D:\ai项目（自用）\nephron`（README 与源码，部署于 `https://haomiaoyan.github.io/nephron/`）。
- 验收技能：`agent-skills/skills/verification/web-acceptance-harness/SKILL.md`（MIT）。
- 流程技能：`plan-sds-review/SKILL.md`、`grilling/SKILL.md`。
- 组件来源：Uiverse（https://uiverse.io/elements）、React Bits（https://www.reactbits.dev/）。
- 字体：Inter Tight，SIL Open Font License 1.1（须随字体附许可文本）。
- 上游仓库：`https://github.com/haomiaoyan/agenttrace`（当前为空）。

---

## 10. Revision log — Round 1（Stage 3 审查）

| # | 发现 | 处理 |
|---|---|---|
| 1 | i18n 引用 `:4-30` 错误 | 改为 `:4/:124/:295` |
| 2 | 代理"已验证"过强 | 改「待验证」+ Phase 0 前置实测 |
| 3 | 依赖清单缺项 | 补 vitest/puppeteer-core/@types/node + 四脚本 |
| 4 | D9 无数据契约 | 增 TraceEvent + 采集器 + 2 样例 |
| 5 | D14 脱敏过粗 | 改 `redact(text:string)` 五规则 + dist grep |
| 6 | 60fps 判据矛盾 | 明确本项目取中位 ≤16.7 ms（≈60fps）；skill §93 原文的 ≤33 ms 作为其自身判据保留引用，不改写 |
| 7 | 对比度阈值缺失 | 补 ≥4.5/≥3.0 两主题 |
| 8 | theme 默认引用不精确 | 拆 `:15-23`，默认在 `:22` |
| 9 | 缺 setViewportSettled | 补 skill 54-82 |
| 10 | 阶段图与八屏矛盾 | 第 7 屏明确为流程八阶段图 |
| 11 | reduced-motion 无 kill 路径 | 补 matchMedia/canvas 不调度/CSS 三层 |
| 12 | 反例验证缺流程 | 补破坏实验 + verify-report.json |
| 13 | 代理风险行写反 | 改待验证 |
| 14 | 字体来源细节 | 补字体路径 + 许可（Round 2 再修） |
| 15 | git init 分支 | `git init -b main` |
| 16 | D15 rawSnippet 冲突 | 改 redactedSnippet + 已脱敏标签 |
| 17 | 验收脚本隔离缺失 | 补启动三前提 + 五陷阱（Round 2 补齐） |

## 11. Revision log — Round 2（Stage 3 复核）

| # | 发现 | 处理 |
|---|---|---|
| 2' | ls-remote 证据与"待验证"结论矛盾 | 改为"未能独立证明代理可用" |
| 5' | 脱敏规则 1 两个替换目标歧义 | 改为"其它任何 D:\... → ~/path" |
| 6' | 60fps 无采样数容错 | 补 ≥120 帧、中位 ≤16.7 ms、≤5% 超 20 ms |
| 10' | 阶段 6 译名漏"独立审查#2" | 改为"独立审查#2+实测校正" |
| 14' | nephron 无字体许可可保留 | 改为"另加 SIL OFL 1.1 许可文本" |
| 17' | 五陷阱只写三条 | 补全五项（截图坐标 clip.y += scrollY、滚动 scrollTo(0,0)） |

### 11.1 关于修订日志准确性的说明（Stage 6a 复核要求）

Round 1/2 日志描述的是**对 Stage 2 计划文档**的修订；其中部分内容在 SDS 中已落到正文，
部分内容以精确引用交给实施者，不在此逐字重抄。逐项状态：

| 日志声称 | SDS 正文状态 |
|---|---|
| i18n 引文、theme 引文、代理待验证、阶段 6 标签、字体许可、git init -b main | 已写入 §2.1/§2.2/§3.1 正文 |
| vitest/puppeteer-core/@types/node 与四个脚本 | **未写入 SDS 正文**：依赖与脚本由实施者依计划文档 Phase 0 与 `package.json` 落地；SDS 只规定脚本名（§6.1） |
| 八屏表（Round 1 #10） | **已在 §4.4.1 完整写入**（Stage 6a 复核修订） |
| 五项状态隔离陷阱（Round 2 #17'） | 正文 §4.6 五陷阱行只写"全部五项"与总数；**五项名称与判据完整见计划文档 Phase 4 与 §2.2 引用的 `SKILL.md:95-103`**，实施者须读原文 |
| 反例验证、verify-report.json、setViewportSettled | 已在 §4.6/§6.1 写入判据；报告格式细节见 §2.2 引用的 skill |

凡日志与正文不一致处，以正文为准；实施者对引用未展开的细节，必须打开被引用技能原文。

---
