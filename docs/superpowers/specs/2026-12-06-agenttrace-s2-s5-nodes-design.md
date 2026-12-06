# s2 / s5 节点图补全 — 短设计

日期：2026-12-06　范围：小改动（在既有画布与数据契约内补全）

## 目标

交接稿遗留问题 1：s2、s5 的节点图只有 1 个孤点。目标是让两屏的节点图成为真正可读的调用链，同时不引入新的 rAF 循环、不破坏脱敏契约。

## 现状（已核实）

- `src/App.tsx:155-162` 仍给 s2 挂 `startTraceGraph`，但 `trace.generated.ts` 里 `screen: 2` 只有 1 条事件。
- s5 的 canvas 在 `0d61724` 被有意移除，现为 logline + `RawSnippetButton`（`App.tsx:227-247`）；数据里 `screen: 5` 只有 molcosmos 的 1 条长事件。i18n 已有 `s5.canvas` 键（中英均有），恢复画布不需要新增文案。
- `trace.generated.ts` 头部写「请勿手改」，但 `bcff882` 已手工扩到 12 个 s6 闸门节点；`tools/collect-trace.mjs` 不含这些节点。本机试跑采集器（`DSH_HOME=D:\dsh-home`）成功写出 8 个事件，会把 s6 的 12 个节点冲掉——漂移真实存在。
- 已确认基线：typecheck 通过、24/24 测试通过、build 通过（309 KB / gzip 112 KB）。

## 方案（已选：方案二）

1. **数据**：在 `trace.generated.ts` 中把 s2 从 1 条扩到 4 条、s5 从 1 条扩到 12 条，沿用 s6 的做法：每条都是真实调用/里程碑的脱敏摘要，`at` 保持 ISO 8601 +08:00，`redactedSnippet` 保持 `redact()` 不动点且 ≤900 字符。保留 s5 原来的汇总事件作为第一条（测试仍校验 session 标识/推仓库/1167 次调用），后续 11 条铺开同一会话的里程碑。
2. **界面**：恢复 s5 的 `figure.stage--wide > CanvasMount`（id `canvas-s5`，`data-figure="trace-graph"`，用 `s5.canvas` 文案），位置放在 logline 之后；s2 画布不动，只因数据变多而自然出现多节点。复用 `TraceGraph` 与 `CanvasMount`，不新增 canvas 模块，全项目仍只有 `frameLoop.ts` 一个 rAF 循环。
3. **采集器同步**：更新 `tools/collect-trace.mjs` 的 `EVENTS`，加入与生成文件一致的 s2/s5/s6 节点定义；找不到会话时保持 rc=0 且保留现有文件。验收时在**仓库副本**里试跑采集器，确认其输出与当前 `trace.generated.ts` 的节点数/关键 id 一致（不在主仓库再试跑，避免误覆盖）。
4. **测试**：在 `tests/redact.test.ts` 增加防回归断言：s2 ≥ 4 节点、s5 ≥ 8 节点、s6 = 12 节点；保留现有「8 屏非空 + 至少一屏多事件」契约与 s5 汇总事件的内容断言。

## 非目标 / 约束

- 不改 `TraceGraph` 的布局、揭示动画或清理逻辑（契约：返回退订函数）。
- 不重新展开 archify 图、iframe 高度、pipeline.svg 删除等其他遗留问题。
- 不提交外网推送；只在本机验证，除非用户另行要求。
- 不把任何原始敏感串写入源码；所有新片段先经 `redact()`。

## 验证

- `npm run typecheck`、`npm test`、`npm run build`、`npm run acceptance`。
- 截图：起本地静态服务后对 s2/s5 截图（滚过触发 IntersectionObserver），确认节点数≥2、无横向溢出；审美由用户目视确认。
- 采集器一致性：副本目录试跑 `DSH_HOME=D:\dsh-home node tools/collect-trace.mjs`，比对关键 id 与节点数。
