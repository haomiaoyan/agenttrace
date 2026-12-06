# AgentTrace · 一次 Agent 任务的完整轨迹

把一次真实 AI Agent 任务的执行链做成可滚动浏览的叙事页面：skill 如何被发现、工作区如何被扫描、工具如何被调用、审查如何发生、产物如何交付。

**线上**：https://haomiaoyan.github.io/agenttrace/

## 技术栈

- React 18 + TypeScript + Vite 6，`base: '/agenttrace/'`
- 动效：GSAP（`ScrollTrigger` 编排入场与节点高亮）
- 图形：canvas 手绘，无图形库；全项目只有一个 rAF 循环（`src/lib/frameLoop.ts`）
- 深浅双主题，默认深色；中英双语
- 字体：Inter Tight 可变字体（自托管，SIL Open Font License 1.1，见 `FONT-LICENSE.txt`）

## 本地运行

```bash
npm ci
npm run dev        # 开发
npm run build      # 类型检查 + 构建到 dist/
npm run preview    # 预览生产构建
```

## 验证

```bash
npm run typecheck   # tsc --noEmit
npm test            # 脱敏单测（24 个）
npm run acceptance  # 无头浏览器验收，报告写 .tmp/verify-report.json
```

`acceptance` 覆盖：横向溢出（4 视口 × 双主题 × 双语言）、WCAG 对比度（两主题）、帧率、
reduced-motion、主题/语言切换持久化、原始记录展开、产物敏感串扫描。每类断言都配一个
「故意破坏」反例，证明它不是恒真的。

## 数据与隐私

页面上的日志片段取自本项目自身的会话轨迹，**全部经 `src/lib/redact.ts` 脱敏**：
本机绝对路径 → `~/workspace` / `~/.dsh`，用户名 → `<user>`，IP → `<ip>`，
代理端口 → `<proxy>`，token → `<redacted>`。

打开展开区看到的标签是「查看原始记录（已脱敏）」——它展示的是脱敏后的文本，
原始片段只在构建期存在于内存，不进产物、不进版本库。

脱敏规则顺序是刻意设计的（先具体后通用），改动前请先看 `tests/redact.test.ts` 里的顺序用例。

## 部署

推送到 `main` 触发 `.github/workflows/deploy.yml`：`npm ci` → `typecheck` → `test` → `build`
→ 发布 `dist/` 到 GitHub Pages。

## 设计文档

- `docs/superpowers/specs/2026-12-05-agenttrace-plan.md` — 计划
- `docs/superpowers/specs/2026-12-05-agenttrace-sds.md` — 软件设计规格
- `docs/superpowers/specs/2026-12-05-agenttrace-handoff.md` — 实施交接
