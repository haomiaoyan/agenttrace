# 交接：创造模式会话继续完成 AgentTrace DSH 插件

## 状态（经核实，2026-12-07）

**Task 1–6 全部未开始。** 仓库 `e88e819`（与 origin/main 同步）中 `plugin/`、`plugin-market/` 均不存在，README 无 plugin 内容，本交接文档与计划/设计三份文档均为未跟踪文件。从 Task 1 起做，不要假设任何实现已落地。

工作目录：`D:\ai项目（自用）\agenttrace`

- 设计：`docs/superpowers/specs/2026-12-07-agenttrace-dsh-plugin-design.md`
- 计划：`docs/superpowers/plans/2026-12-07-agenttrace-dsh-plugin.md`

## 执行顺序

按计划 Task 1 → 2 → 3 → 4 → 5 → 6 顺序做。Task 4（安装）与 Task 6（运行时验证）需要创造模式的 `plugin_manager`；Task 1–3、5 是普通文件编写，任何模式可做。

### Task 4 安装：权限与失败处理

- `install_bundle` 需要 danger-full-access / 用户批准。本会话若审批被自动拒绝，不要反复重试、不要改 preset 给自己加工具。
- target 参数：计划中写的是 `agenttrace/plugin` 绝对路径。**先确认工具接受本地目录 spec**；若不接，查 `@deepseek-ai/dsh-plugin-manager` README 的 `installBundle` 参数说明，改用其支持的本地目录形式。
- 读返回的 `application` 字段：`applied` 才算生效；`restart-required` 记录后继续；`failed` 先诊断。
- 记录本次使用的 profile 名（`$DSH_PROFILE`，预期 `desktop`）；验证与卸载都针对该 profile。

### Task 6 运行时验证：可执行判据

- 页面 URL：从运行环境读取当前 Harness Web GUI URL（本会话曾为 `http://127.0.0.1:63709`，端口会变，以运行时上下文为准），不要新开浏览器、不要改 HOME 或找 token。
- slot：计划假定 `conversation.composer.dock`（模板默认）。安装后用 `cordis_inspect_query Slots.listSubTree`（若可用）确认该 slot 实际存在；若不可用，检查控制台是否出现 `slot entry crashed in '<slot>'`。
- 期望可断言内容：两张图分别出现 16 个仓库名（如 `molcosmos`、`agenttrace`）和 12 个里程碑标题（如 `组建选题团`、`推上 GitHub`），条形图最大值为 `63`。
- 深浅主题：切换后截图或 DOM 对比，确认图仍可见、无硬编码色导致的不可读。
- UX 审查：按 `dsh-doc` skill 的 `references/verification.md` 做一次（可发现性、主流程、反馈、视觉一致性）；无子 agent 时自审并声明。
- 卸载方式：需要回退时用 `plugin_manager` `action: remove_bundle`，移除本次安装的 bundle；恢复前先确认 bundle 标识。

## 发布（Task 5 产物）

- 索引 URL 二选一，必须定下来并写进 `plugin-market/README.md`：
  - GitHub Pages：`https://haomiaoyan.github.io/agenttrace/plugin-market/index.json`
  - raw 文件：`https://raw.githubusercontent.com/haomiaoyan/agenttrace/main/plugin-market/index.json`
- Git 源固定 40 位 commit SHA：每次修改插件都要 push 新 commit → 更新索引中的 `commit`、`version`、`publishTimestamp` → 再 push。index.json 本身不需要改 commit SHA 指向自己。

## 完成定义

1. `plugin/` bundle 通过 `parseMarketIndex` 校验，索引可被 Discover 添加；
2. 插件在目标 profile 中安装为 `applied`，两张图在真实页面渲染且无 slot crash；
3. 深浅主题可读、16/12 数据条数与期望文本可见；
4. README 有插件入口小节，`plugin-market/README.md` 有确定的索引 URL 与安装/卸载步骤；
5. UX 审查完成、范围内缺陷修复、验证状态与未验证项报告完毕。

## 硬约束

- 不要改 preset 给自己加工具。
- 不要在插件数据里写本机路径、用户名、代理端口、token。
- 站点源码（`src/`）不需要为插件改动；插件是独立 bundle。
- 市场索引是静态 JSON，没有中央上传入口；用户添加索引 URL 后自行安装。
