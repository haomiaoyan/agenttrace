# s2/s5 节点图补全 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** s2 节点图从 1 个孤点扩为 4 个真实 skill 发现节点；s5 恢复时间线画布并从 1 条扩为 12 个真实里程碑节点；采集器与生成数据同步。

**Architecture:** 继续沿用 `TraceGraph` + `CanvasMount` 两个既有模块，不新增 rAF 循环。数据集中在 `trace.generated.ts`，采集器 `collect-trace.mjs` 能重新生成同样的节点。测试先锁定节点数量与脱敏契约，再改数据/界面。

**Tech Stack:** React 18 + TypeScript 5.6 + Vite 6 + vitest 2。

**Spec:** `docs/superpowers/specs/2026-12-06-agenttrace-s2-s5-nodes-design.md`

## Global Constraints
- 全项目只有一个 rAF 循环：`src/lib/frameLoop.ts` 的 `subscribeFrame`；canvas 模块不得自启 rAF。
- `setupScrollAnimations` 必须返回 `() => mm.revert()`，不是 `kill()`。
- `redactedSnippet` 必须是 `redact()` 的不动点，≤900 字符，不含本机路径/用户名/代理端口/token。
- 不推送外网；验证只在本机跑。
- 超过 1 KB 的脚本用 `write` 写文件；改文件用 `edit` 定点替换，不整文件重写。

## Review Focus
- s5 恢复画布后 reduced-motion 下必须静态、无循环 rAF → Task 3 的 acceptance 步骤。
- s5 原汇总事件内容不能丢（session 标识、push、1167 次调用）→ Task 1 测试。
- 采集器重跑不能把 s2/s5/s6 节点冲掉 → Task 4 副本试跑。
- 新增片段不能带敏感串 → Task 1 的不动点断言。
- s2/s5 节点图必须真的有多节点 → Task 1 的数量断言。

---

### Task 1: 测试先行 — 锁定节点数量契约

**Files:**
- Modify: `tests/redact.test.ts`

**Interfaces:**
- Consumes: `traceEventsFor(screen)`（来自 `src/data/trace.generated.ts`）
- Produces: 无新符号；测试失败信息指出 s2/s5 节点不足。

- [ ] **Step 1: 写失败测试**

在 `describe('traceEvents — 真实数据契约')` 内追加：
```ts
it('s2 与 s5 的节点图不是孤点', () => {
  expect(traceEventsFor(2).length).toBeGreaterThanOrEqual(4);
  expect(traceEventsFor(5).length).toBeGreaterThanOrEqual(8);
});
```
保留现有 s5 汇总事件断言（`session-79fcd236`、`git push -u origin main`、`1167 次工具调用`）不动。

- [ ] **Step 2: 跑测试确认失败**

Run: `npm test`
Expected: FAIL，新断言显示 s2=1、s5=1。

### Task 2: 扩充 s2/s5 真实数据

**Files:**
- Modify: `src/data/trace.generated.ts:20-70`（s2 事件之后、s3 之前插入 3 条；s5 事件之后插入 11 条）

**Interfaces:**
- Consumes: `TraceEvent` 类型（`src/data/trace.types.ts`）
- Produces: `traceEvents` 中 screen=2 共 4 条、screen=5 共 12 条。

- [ ] **Step 1: 插入 s2 的 3 个节点**

在 `s2-skill-discovery` 之后插入 3 条 `screen: 2` 事件，id 分别为 `s2-skill-modlens`、`s2-skill-guizang`、`s2-skill-imagegen`，标题对应 3 个被扫描到的 bundle skill 目录，`tool: 'ops_bash'`，`at` 为 `2026-11-18T17:28:3{2,3,4}+08:00`，`redactedSnippet` 用 `find` 结果里真实的目录名（以 `~/.dsh/profiles/…/skills` 开头的脱敏路径）。

- [ ] **Step 2: 插入 s5 的 11 个里程碑节点**

保留 `s5-molcosmos-push` 为第一条，在其后插入 11 条 `screen: 5` 事件，id 为 `s5-m1`…`s5-m11`，标题覆盖 molcosmos 会话的里程碑：选题启动、专家团、确定主题、建仓写 package.json、首次提交、推 GitHub、README、结构化访谈、子代理核事实、交人审核、工具调用统计。`at` 从 `2026-10-26T15:38:02+08:00` 起按分钟递增，`redactedSnippet` 逐条摘录原汇总字符串中的真实行，每条 ≤900 字符且不含敏感串。

- [ ] **Step 3: 跑测试确认通过**

Run: `npm test`
Expected: 25 passed（原 24 + 新 1）。

### Task 3: 恢复 s5 画布

**Files:**
- Modify: `src/App.tsx:226-247`

**Interfaces:**
- Consumes: `s5Events`（Task 2 的 12 条）、`startTraceGraph`、`CanvasMount`、`t('s5.canvas')`
- Produces: `canvas-s5` 元素重新挂载。

- [ ] **Step 1: 在 logline 的 `</div>` 与 `</div>`（`section__stage` 结束）之间插入 figure**

```tsx
<figure
  className="stage stage--wide"
  data-figure="trace-graph"
  data-reveal
  style={{ marginTop: 16 }}
>
  <CanvasMount
    id="canvas-s5"
    ariaLabel={t('s5.canvas')}
    start={(canvas, o) => startTraceGraph(canvas, s5Events, o)}
  />
  <figcaption className="stage__caption">{t('s5.canvas')}</figcaption>
</figure>
```
照搬 s6 的同类结构；不改 `TraceGraph` 或 `CanvasMount` 源码。

- [ ] **Step 2: 跑 typecheck + build**

Run: `npm run typecheck && npm run build`
Expected: rc=0。

### Task 4: 采集器同步与一致性验证

**Files:**
- Modify: `tools/collect-trace.mjs:252-415`（EVENTS 数组）

**Interfaces:**
- Consumes: 生成文件中 s2/s5/s6 的 id、标题、时间戳、片段文本
- Produces: 采集器重跑得到与当前生成文件一致的节点集合。

- [ ] **Step 1: 更新 EVENTS 定义**

在 `EVENTS` 数组中，把 `s2-skill-discovery` 一条扩为 4 条（id/标题与 Task 2 一致）；把 `s5-unlink` 一条替换为 `s5-molcosmos-push` + `s5-m1`…`s5-m11`；把 `s6-gate` 一条替换为 `s6-gate-d1`…`s6-gate-d12`。`pick` 用工具名+正则定位真实调用；`shape` 从日志原文整形，不编造。

- [ ] **Step 2: 副本试跑采集器**

```bash
cp -r . /tmp/agenttrace-collector-check   # 或 Windows 等价临时目录
cd /tmp/agenttrace-collector-check
DSH_HOME='D:\dsh-home' node tools/collect-trace.mjs
grep -c "s2-skill-" src/data/trace.generated.ts   # 期望 4
grep -c "screen: 5" src/data/trace.generated.ts   # 期望 12
grep -c "s6-gate-d" src/data/trace.generated.ts   # 期望 12
```
若本机会话记录缺少某里程碑，采集器按原有 rc=0 语义保留现有文件；此时记录缺口并如实告知用户，不伪造数据。

### Task 5: 全量验证与视觉确认

**Files:** 无（验证任务）

- [ ] **Step 1: 四条验证命令**

Run: `npm run typecheck && npm test && npm run build && npm run acceptance`
Expected: typecheck rc=0；tests ≥25 passed；build 成功；acceptance 全 PASS、nonVacuityFailed=0。

- [ ] **Step 2: 截图确认**

起本地静态服务，滚过 s2/s5 触发 IntersectionObserver，对两屏截图；确认节点数≥2、无横向溢出。审美由用户目视确认（本任务只给数值与截图，不替用户下"好看"结论）。
