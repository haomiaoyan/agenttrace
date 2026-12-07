# 交接：创造模式会话继续完成 AgentTrace DSH 插件

## 状态（核实于 2026-12-07，HEAD `dec7ee3`）

**Task 1–6 全部未开始。** 仓库中 `plugin/`、`plugin-market/` 均不存在；`git log --all` 没有任何 plugin/bundle/market 提交；`README.md` 无插件小节。本交接、计划、设计三份文档已在 `dec7ee3` 中提交，`git status` 干净——不要重复 `git add`。

工作目录：`D:\ai项目（自用）\agenttrace`

- 设计：`docs/superpowers/specs/2026-12-07-agenttrace-dsh-plugin-design.md`
- 计划：`docs/superpowers/plans/2026-12-07-agenttrace-dsh-plugin.md`

## 环境事实（已核实，直接用）

| 项 | 值 |
| --- | --- |
| DSH profile | `desktop`（`$DSH_PROFILE=desktop`） |
| DSH 运行时版本 | **`0.2.2-rc.5`**（`engines.dsh` 比对的是它；桌面应用版本 `2.0.24-next` 不参与比较） |
| 页面 | 从运行时上下文读当前 Web GUI URL，端口会变；不要新开浏览器 |
| 审批 | `plugin_manager` 需 danger-full-access。若审批被自动拒绝，**不要重试、不要改 preset 给自己加工具** |
| 站点 tsconfig | `include: ["src", "vite.config.ts"]`，`plugin/` 不在类型检查范围内，但仍须跑 `node --check` |

## 已核实的关键 API 事实

1. **`install_bundle` 接受绝对本地目录。** 其 `invalid-spec` 提示原文：*"Retry with an npm package name, a git URL, a tarball URL, or an absolute local directory."* 直接用 `D:\ai项目（自用）\agenttrace\plugin` 即可，不需要先 `npm pack`。
2. **`application` 有五个值**：`applied` / `restart-required` / `overridden` / `failed` / `cancelled`。只有 `applied` 或 `overridden` 算生效；`restart-required` 附带 `restartReason`（`no-hmr` / `package-moved` / `host-module` / `unmanaged-plugin` / `module-comparison`），记录后继续，重启才生效。
3. **`already-installed` 必须先 `remove_bundle`。** 同一 spec 重复安装会直接报这个错，不会报告 `changed: false`。改版本或改位置都要先卸再装。
4. **`engines.dsh` 写错会拒装。** 运行时不满足时返回 `incompatible-version`，并带 `incompatible[].requirements`。**不要加版本豁免**（有崩溃与数据丢失风险）。
5. **`dsh.client.platform` 是必填字段**（Web 端取值 `web`），只写 `inject`/`immediately` 不够。
6. **主题 token 现在可以枚举**：本会话有 `cordis_inspect_*`，用 `Theme.listTokens` 能拿到全部 `--dsw-*` 名字。已确认存在：`--dsw-alias-label-primary`、`--dsw-alias-label-secondary`、`--dsw-alias-bg-layer-1`、`--dsw-alias-bg-layer-2`、`--dsw-alias-border-l1`、`--dsw-alias-brand-primary`、`--dsw-alias-state-success-primary`。计划里"无法核查 token 名"的假设已过期。

## 计划里必须先修掉的错（已在计划文档中改好）

1. **`engines.dsh: '>=2.0.0'` → `'>=0.2.0 <0.3.0'`。** 运行时是 `0.2.2-rc.5`，`>=2.0.0` 不满足，安装必被拒。计划 Task 1 与 Task 5 的索引条目都要改。
2. **数据字段名错。** 计划写 `name / commits / lastCommit`，实际 `RepoNode` 是 **`id / lastCommit / commitCount`**（`src/canvas/RepoGraph.tsx`）。照计划写提取脚本会取到空值，16 条断言必挂。
3. **`parseMarketIndex` 校验的是索引 JSON，不是 bundle。** 原完成定义把它当成 bundle 的校验器，主谓写错了。
4. **screen=5 有一条事件不能直接进时间线。** `s5-molcosmos-push` 标题是「从选题到上线：一次真实的交付链」——叙事句，违反 spec 的"只写数据标签"；且它的 `at` 是 `15:38:02`，排在 `s5-m6`（15:19）与 `s5-m7`（16:49）之间，按 `at` 排序会插进时间线正中。**要么换成数据标签，要么剔除并声明"11 节点"。** 这决定 Task 3 的文案审查能否通过。

## 执行顺序

Task 1 → 2 → 3 → 4 → 5 → 6。Task 4、6 需要创造模式的 `plugin_manager`；Task 1–3、5 是普通文件编写，任何模式可做。

## Task 4 安装

- target：`D:\ai项目（自用）\agenttrace\plugin`（绝对目录，见上文事实 1）。
- 读返回的 `application`：`applied` 才算生效；`restart-required` 记录 `restartReason` 后继续；`failed` 看 `error.code` 再决定。
- 记录 profile：`desktop`。验证与卸载都针对它。

## Task 6 运行时验证

- **slot 先查再信。** 用 `cordis_inspect_query`（`platform: client`，`provider: Slots`，`method: listSubTree`，`input: {"root": "conversation.composer.dock"}`）。
- **`conversation.composer.dock` 很可能不够用**：它存在、`kind: list`、`scope: session`，但 **`ownerProps` 为空**（组件拿不到任何自有 props），且当前已有 7 个占用者（`activity`、`usage`、`cost-meter`，加三个 connector 的 stats 与一个 cli-live）。它是输入框下方的一条环境条，不是面板——16 行条形图 + 12 节点时间线塞进去会挤成一团。
- **过窄时的退路**（spec 已预留）：改注入 `sidebar.right.pane.tab`（keyed，key 域开放，当前无占用）或 `plugins.detail.section`（list，适合整块内容）。换 slot 后重跑本节判据。
- **可断言内容**（不满足即失败）：
  - 16 个仓库名可见，含 `molcosmos`、`agenttrace`；
  - 条形图最大值 `63`（`molcosmos`）；
  - 里程碑标题可见，含 `组建选题团`、`推上 GitHub`；
  - 控制台无 `slot entry crashed`。
- **深浅主题**：切换后截图或 DOM 对比，确认两张图仍可读、无硬编码色导致的对比度不足。
- **UX 审查**：按 `dsh-doc` skill 的 `references/verification.md` 做一次（可发现性、主流程、反馈、视觉一致性）；无子 agent 时自审并声明。
- **卸载**：`plugin_manager` `action: remove_bundle`，target 用 bundle 包名（不是目录）。先 `list_bundles` 确认标识。

## 发布（Task 5 产物）

- **索引必须能被直接抓到**：UTF-8 JSON、2xx、**不得重定向**、默认上限 128 MiB。
- **GitHub Pages 路径是唯一当前可行的托管方式，但索引必须放进 `public/`。** `deploy.yml` 只 `upload-pages-artifact` 了 `dist`，而 `plugin-market/` 在仓库根不会进 dist。实测：`https://haomiaoyan.github.io/agenttrace/` 返回 200，`/agenttrace/plugin-market/index.json` 返回 **404**。
  - 做法：把索引写到 `public/plugin-market/index.json`（`public/pipeline.html` 就是这么进 dist 的），push 后由 workflow 发布，URL 变为 `https://haomiaoyan.github.io/agenttrace/plugin-market/index.json`。
  - 若坚持放在仓库根的 `plugin-market/`，则只能用 raw 文件，但那不是 Pages 产物；本机 curl 该 raw 地址返回 000（网络原因，未定论），接手方需自行验证可达性。
- **索引字段**（`format: 1`）：顶层 `title` 必填（LocalizedText），`plugins` 非空；每个版本需**精确 SemVer** + `publishTimestamp`（整数 Unix 秒，`[0, 10^11)`）；git 源必须是 **40 位小写 commit SHA** + 可选 `path`（相对 POSIX 目录）。
- **自校验**：`parseMarketIndex(value, indexUrl)` 的第二个参数必须是**绝对 URL**（相对 icon 靠它解析）；再用 `marketInstallTarget(name, version)` 确认产出。git 源产出的 spec 形如 `git+https://github.com/haomiaoyan/agenttrace.git#<40-hex>&path:/plugin`。
- **版本更新流程**：push 新 commit → 改索引里的 `commit`、`version`、`publishTimestamp` → 再 push。索引本身不指向自己的 commit。

## 完成定义

1. `plugin/` 为合法 bundle：`node --check plugin/client.js` 通过，`package.json` 含 `dsh.bundle.patch`、`dsh.client.platform: 'web'`、`engines.dsh: '>=0.2.0 <0.3.0'`；
2. `plugin_manager install_bundle` 返回 `application: applied`（或 `restart-required` 且已记录），`list_bundles` 中可见且启用；
3. 真实页面中两张图渲染，上文四项可断言内容全部命中，无 slot crash；
4. 深浅主题均可读；
5. 索引通过 `parseMarketIndex` 校验，URL 可被 Discover 添加，`public/plugin-market/README.md` 写明确切 URL 与安装/卸载步骤；
6. UX 审查完成、范围内缺陷已修、验证状态与未验证项报告完毕。

## 硬约束

- 不要改 preset 给自己加工具。
- 不要在插件数据里写本机路径、用户名、代理端口、token。
- 站点源码（`src/`）不为插件改动；插件是独立 bundle。
- 市场索引是静态 JSON，没有中央上传入口；用户添加索引 URL 后自行安装。
- 不添加版本豁免（`set_version_exemption`）绕过 `engines.dsh`。
