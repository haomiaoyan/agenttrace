# AgentTrace — 实施交接文档（Stage 7）

日期：2026-12-05
对象：新会话的实施者（Stage 8，subagent-driven development）
状态：可进入实现。本文是入口，SDS 是权威规格。

---

## 1. 阅读顺序

1. **本文**（5 分钟）：环境、硬约束、批次、易错点。
2. **SDS** `2026-12-05-agenttrace-sds.md`（492 行）：精确接口、行为规格、决策理由。
3. **计划** `2026-12-05-agenttrace-plan.md`（195 行）：基线现状、八屏结构来源、代理实查记录。
4. **参照实现** `D:\ai项目（自用）\nephron`：所有 file:line 引用指向它，按需打开。

**冲突规则：SDS 与代码不一致时，代码优先。** 不要为了迎合文档写出错误代码；
若发现 SDS 的断言与真实文件不符，以真实文件为准并在实现记录中标注。

---

## 2. 环境

| 项 | 值 |
|---|---|
| 工作区 | `D:\ai项目（自用）`（MSYS 路径 `/d/ai项目（自用）`） |
| 项目目录 | `D:\ai项目（自用）\agenttrace`（新建；目前只有 `docs/superpowers/specs/`） |
| 远程仓库 | `https://github.com/haomiaoyan/agenttrace`（网页存在，当前为空） |
| 目标 Pages | `https://haomiaoyan.github.io/agenttrace/` |
| 代理 | `http://127.0.0.1:26520`（有服务，但**未证实可作稳定 GitHub 代理**；Phase 0 必须实测） |
| git 全局配置 | 无 proxy 项；push 必须显式带 `-c http.proxy=... -c https.proxy=...` |
| GitHub API | 未认证 403（IP 限流），不要依赖 |
| 参照项目 | `D:\ai项目（自用）\nephron`（线上 `https://haomiaoyan.github.io/nephron/`） |
| 验收技能 | `D:\ai项目（自用）\agent-skills\skills\verification\web-acceptance-harness\SKILL.md` |
| 构建 | 只用 npm（`npm ci` / `npm run build`），与 nephron 一致 |
| 本地预览 | `node tools/serve.mjs 5174` 风格（nephron 用 Vite dev，注意 Vite 在本机可能只绑 `::1`） |
| 浏览器测试 | `tools/*.mjs`，需后台跑（>2 分钟） |

---

## 3. 硬约束（违反即返工）

| 约束 | 违反后果 |
|---|---|
| `vite.config.ts` `base: '/agenttrace/'` | Pages 子路径资源 404 |
| `git init -b main` | 非 main 不触发 deploy.yml |
| 默认主题 dark，键 `agenttrace:theme` | 违反 D11 |
| 中英双语 `dict.zh`/`dict.en` + `useI18n()` | 违反 D6 |
| 只引 GSAP；`motion` 仅用于 RubberSegment 例外 | 违反 D3 |
| canvas 单一 rAF，经 `lib/frameLoop.ts` 订阅 | 双循环掉帧，违反 §4.4 |
| reduced-motion 用 `mm.revert()` + canvas 不订阅 rAF | 残留动画，D12 失败 |
| 脱敏顺序：完整代理串 → 裸端口 → IP 字面量 → token | 端口/IP 残留，隐私泄漏 |
| 产物中不得出现 `D:\` / `lenovo` / IP / `26520` / token | 公开仓库隐私泄漏 |
| `rawSnippetOriginal` 不进产物、不进 git | 违反 D14 |
| grep 用 `-E` 且含 token/裸端口，positive control 植入 `dist/` 内 | 假阴性放过泄漏（已实测 BRE 会漏） |
| 帧率判据：弃前 1 s + 中位 ≤16.7 ms + ≥120 帧 + ≤5% 超 20 ms | D12 不一致 |
| 对比度：正文 ≥4.5（<24px 非 bold）、大字 ≥3.0（≥24px 或 ≥18.66px bold），两主题各算 | D12 不一致 |
| 视口固定 375/768/1280 px × 双主题；`setViewportSettled` | 假绿/偶发 FAIL |
| 五状态隔离陷阱全部实现 | 假绿 |
| 每个断言配反例验证，报告写 `.tmp/verify-report.json` | 恒真断言 |

---

## 4. 实测数值（不要重新估算）

| 数值 | 值 | 来源 |
|---|---|---|
| Inter Tight 字体 | 44,872 字节 | `stat -c%s` |
| nephron i18n | zh 103 + en 103 = 206 条（`grep -c "'"` 命中 229 行） | 实测 |
| nephron src | 55 文件、11 个 section tsx（7 屏 + 4 Flow） | `find` |
| 样例 hash 前缀 | `19e66020`（`grill-me/SKILL.md` SHA-256 前 8 位） | `sha256sum` 实测 |
| 代理 26520 | 有服务（curl 400），可用性待 Phase 0 验证 | 实测 |
| 远程 `agenttrace` | 空仓库 | 网页 `This repository is empty` |
| 60fps 判据 | 中位 ≤16.7 ms，弃 1 s，≥120 帧，≤5% >20 ms | skill §93 + D12 收严 |

---

## 5. 批次清单（每批独立可回退）

| Batch | 内容 | Tag |
|---|---|---|
| 0 | 脚手架 + `trace.types.ts` 手写契约 + 代理实测 + 字体与 SIL OFL 1.1 许可 | `v0.0.0-scaffold` |
| 1 | theme + i18n + components（含八屏所需）+ App 8 屏骨架 | `v0.1.0-shell` |
| 2 | canvas/GSAP（含 frameLoop、mm.revert）+ reduced-motion | `v0.2.0-motion` |
| 3 | redact + trace 数据与采集器 + 单测 | `v0.3.0-trace` |
| 4 | acceptance + deploy.yml + 反例验证 | `v0.4.0-acceptance` |

---

## 6. 五个最容易犯的错

1. **grep 用 BRE 而非 `-E`**：`\|` 是字面管道，会漏掉路径和用户名——已实测，原模式只匹配 IP 与端口，泄漏产物照样"全绿"。
2. **只 kill timeline 不 revert matchMedia**：GSAP `matchMedia` 的 context 会残留，必须 `mm.revert()`。
3. **redact 顺序错**：通用 IP 正则先跑会把 `127.0.0.1:26520` 变成 `<ip>:26520`；必须完整代理串 → 裸端口 → 字面量 IP。
4. **60fps 判据不一致**：skill §93 写 ≤33 ms（实为 30fps），本项目按 D12 取 ≤16.7 ms；四处（§4.4/§4.6/§6.2/§7）已统一，别照抄 skill 的 33 ms。
5. **acceptance 断言恒真**：视口不稳定、截图坐标、滚动位置、token 泄漏都会造成假绿；每类断言必须注入一个已知破坏确认 FAIL。

---

## 7. 验收摘要

必须全绿才可交付：
- `npm run build`（含 `tsc --noEmit`）
- `npm test`（redact 六类规则断言）
- `node tools/acceptance.mjs`，`.tmp/verify-report.json` 每断言有实测 detail
- `grep -rnE 'D:\\|lenovo|18\.163\.6\.199|26520|ghp_[A-Za-z0-9]+|Bearer ' dist/` 无命中
- 反例验证：每类断言故意破坏时 FAIL
- Pages 可访问，中英切换、主题切换、节点展开可用

明确不承诺：主观"观感好"、iOS Safari/旧 Edge、离线可用、本次会话外的日志数据。

---

## 8. 开放问题（实施者默认假设）

- 语言切换默认沿用 RubberSegment（保留 `motion`，D3 单一例外）。
- 8 屏文案由实施者按决策表与真实事件撰写，双语。
- hash 前缀默认 8 字符。
- 部署域名 `https://haomiaoyan.github.io/agenttrace/`。

---

## 9. 交付前

按 `delivery-no-pseudoblock` 技能过 D1–D12 闸门，贴闸门快照；然后向用户汇报：做了什么、还差什么、需要用户做什么（人工审核/上架由用户完成）。
