# AgentTrace DSH 插件（含市场发布）— 设计说明

日期：2026-12-07

## 目标

把 AgentTrace 的两张图做成 DSH 常驻插件面板：16 仓库活跃度条形图、s5 工具调用里程碑图。不搬 8 屏叙事，不放客套文字，只呈现数据本身。产出物还要能以 DSH 插件市场索引的形式发布，供他人添加索引后安装。

## 已核实的事实（来自安装的 DSH 2.0.24-next）

- 创造模式（ptc preset）确实挂载 `tool-plugin-manager` 与 `tool-plugin-market`，可以用它创建/安装插件。之前"创造模式不带插件工具"的说法是错的。
- UI 插件以 bundle 形式在工作区编写，用 `plugin_manager install_bundle` 安装到 profile；不能直接写 profile 的 package.json/cordis.patch.yml。
- 插件 UI 只能在既有 slot 注入组件，不能替换 app root、不能挂第二个应用到 document.body。
- 明确禁止 iframe 承载独立 HTML 页面：iframe 拿不到宿主主题 token 与 locale。现有 `pipeline.html` 不能复用，但本次不做流水线图，无影响。
- 插件必须继承宿主主题（`--dsw-alias-*` token）与 locale，不硬编码颜色；不 require 宿主 Client 包，自己写控件。
- 当前会话没有 `cordis_inspect_*` 工具，无法确定具体 slot 的 props/尺寸；模板约定用 `conversation.composer.dock`。插件先做成最小版本装上，再用已连接页面验证。

## 范围

- 两张图：仓库活跃度（16 行，横向条形）与工具调用里程碑（12 节点时间线/折线）。
- 数据来源：现有 `src/data/repos.generated.ts` 与 `src/data/trace.generated.ts` 的 screen=5 事件。插件内自带编译后的静态数据副本。
- 呈现：宿主原生 React 组件 + 主题 token；无 GSAP、无 canvas、无 rAF、无 iframe。
- 文案：只写数据标签（仓库名、提交数、日期；里程碑标题、时间），不写"这是一次真实的……"之类叙事句。

## 发布到插件市场（用户新增目标）

DSH 市场不是"上传到中央服务器"，而是发布一份**索引 JSON**（format 1），用户把索引 URL 加入 Discover 设置后即可看到并安装。已核实（安装包 `@deepseek-ai/dsh-plugin-market-index` 的 `src/types.ts`）：

- 顶层：`format: 1`、`title`、`description?`、`metadata`（categories/labels/sortKeys 声明）、`plugins`。
- 每个插件：`name`（唯一包名）、`title`/`description`（LocalizedText）、`icon`（绝对 URL 或 data:）、`author`?、`homepage`?、`repository`?、`metadata`、`versions`。
- 每个版本：`version`（精确 SemVer）、`publishTimestamp`（Unix 秒）、`source`、`engines.dsh?`。
- 安装源二选一：npm（`name@version`，可带 registry）或 git（canonical https + **40 位 commit SHA** + 可选 `path:` 包目录）。Git 源必须固定提交，不能用分支名。
- 用户配置索引 URL 后，市场读取器校验并显示；安装走 `pluginManager.installBundle`。

因此发布路径选择：把 bundle 作为**公开 GitHub 仓库中的目录**发布，索引用 git 源固定到发布 commit（`path:` 指向 bundle 目录），索引 JSON 托管在 `haomiaoyan.github.io` 或仓库 raw 文件。这样不依赖 npm 发布权限，且版本可追溯。

## 非目标

- 不搬 s1/s2/s4/s6/s7/s8 的叙事与装饰。
- 不做 pipeline.html / archify 图。
- 不改原 agenttrace 站点代码。
- 不在计划阶段安装插件或写 profile。
- 不搭建私有市场服务；只产出可被用户添加索引 URL 的静态索引。

## 风险与对策

- slot 尺寸未知 → 第一版只做自适应窄组件，安装后在真实页面验证；若 `conversation.composer.dock` 过窄，改为在插件面板页展示。
- 主题不一致 → 容器全部用 `--dsw-alias-*`，图表色用少量语义色 token；深浅主题都截图核对。
- 数据重叠/裁切 → 条形图用横向滚动容器 + 最小行高，时间线用交错标签与 hover 展开，不依赖绝对像素定位。

## 验证方式

- 保守验证：JS 语法、manifest 字段、locale 文案、图标格式、两张图的静态数据条数。
- 运行时验证：安装后在 DSH 页面确认 slot 渲染、无控制台崩溃、深浅主题可读；无浏览器控制时如实报告未验证项。
- UX 审查：按 DSH 插件规范做一次独立 UX 审查（无子 agent 则自审并声明）。
