/**
 * 真实轨迹数据（SDS §4.5）。由 `node tools/collect-trace.mjs` 从本机会话记录生成，
 * 请勿手改——每个 `redactedSnippet` 都是 `redact()` 的输出，改这里就等于绕过脱敏。
 *
 * 时间是各次调用在会话里被记录的时刻（+08:00）。8 个事件来自同一条任务链上的
 * 不同会话：11-18 的 skill 隔离、12-04 的工作区勘察、12-05 的规划与实施。
 * 所以 screen 顺序是叙事顺序，不是严格的时间顺序。
 */
import type { TraceEvent } from './trace.types';

export const traceEvents: TraceEvent[] = [
  {
    id: 's1-repo-probe',
    screen: 1,
    title: { zh: '先确认仓库存在', en: 'Confirm the repo exists' },
    tool: 'ops_bash',
    at: '2026-12-05T10:57:20+08:00',
    redactedSnippet: '$ git -c http.proxy=http://<proxy> ls-remote https://github.com/haomiaoyan/agenttrace 2>&1\n→ git 无 ref 输出，rc=0；页面标记 "This repository is empty"',
  },
  {
    id: 's2-skill-discovery',
    screen: 2,
    title: { zh: 'Skill 发现的真实范围', en: 'Where skills actually live' },
    tool: 'ops_bash',
    at: '2026-11-18T17:28:31+08:00',
    redactedSnippet: '$ find ~/.dsh -maxdepth 6 -type d -iname "skills" 2>/dev/null | head -40\n→ 4 个 skill 目录，全在 profile 的 node_modules 下\n~/.dsh/profiles/desktop/node_modules/@liustack/modlens/skills\n~/.dsh/profiles/desktop/node_modules/dsh-guizang-design/skills\n~/.dsh/profiles/desktop/node_modules/dsh-image-gen/skills',
  },
  {
    id: 's3-workspace-scan',
    screen: 3,
    title: { zh: '工作区有多少活仓库', en: 'How many live repos' },
    tool: 'ops_bash',
    at: '2026-12-04T17:39:50+08:00',
    redactedSnippet: '$ for d in */; do [ -d "$d/.git" ] && git -C "$d" rev-list --count HEAD; done\n→ 15 个 git 仓库（扫描时本项目尚未建仓，现为 16 个），commit 数 1–63\nagent-skills                 2026-12-04      8 commits\nroom-of-light                2026-11-29     35 commits\nstyle-recipe                 2026-11-29      3 commits',
  },
  {
    id: 's4-plan',
    screen: 4,
    title: { zh: '15 条决策落成计划', en: '15 decisions, one plan' },
    tool: 'write',
    at: '2026-12-05T11:10:14+08:00',
    redactedSnippet: 'write docs/superpowers/specs/2026-12-05-agenttrace-plan.md\n→ Created file，419 行\n决策表 15 条：D1 … D15',
  },
  {
    id: 's5-molcosmos-push',
    screen: 5,
    title: { zh: '从选题到上线：一次真实的交付链', en: 'From topic to live: one real delivery chain' },
    tool: 'ops_bash',
    at: '2026-10-26T15:38:02+08:00',
    hashPrefix: '0e762594',
    redactedSnippet: [
      '# 会话 session-79fcd236 —— molcosmos（分子宇宙）课程项目，46 轮 / 1167 次工具调用',
      '',
      'T+00:00  用户  「医学人工智能导论的项目，只有一个大概念」',
      'T+00:02  get_expert_team   {"team":"内容选题策划团"}',
      'T+00:02  summon_expert_team  → 专家团产出多个选题方向',
      'T+00:31  用户  「那就选第一个主题」',
      'T+02:11  write  package.json  {"name":"molcosmos","description":"MolCosmos · 分子宇宙"}',
      'T+09:15  git init -b main && git commit -m "MolCosmos: AI drug discovery…"',
      'T+09:20  git remote add origin https://github.com/haomiaoyan/molcosmos.git',
      'T+09:20  git push -u origin main  →  new branch main -> main',
      'T+10:21  write  README.md  「一粒药里的 AI：从 10⁶⁰ 个可能分子，到一片获批的药」',
      'T+81:50  skill  {"name":"grilling"}  ← 大改前的结构化访谈',
      'T+83:30  subagent  核验 AI 制药里程碑事实（用于时间线章节）',
      'T+85:11  present  docs/spec-hero-molecule-and-tools.md  ← 交人审核后再动手',
      '',
      '→ 全程 235 次 edit / 112 次 write / 502 次 ops_bash',
      '→ 路径与用户名已在采集时替换为占位符',
    ].join('\n'),
  },
  {
    id: 's6-gate-d1',
    screen: 6,
    title: { zh: 'D1 责任转嫁', en: 'D1 责任转嫁' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:08+08:00',
    redactedSnippet: 'D1 责任转嫁\n→ 扫描消息文本：无「你告诉我 / 你确认 / 你这边」类索要可自取信息',
  },
  {
    id: 's6-gate-d2',
    screen: 6,
    title: { zh: 'D2 半途交付', en: 'D2 半途交付' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:09+08:00',
    redactedSnippet: 'D2 半途交付\n→ 核对本会话已识别子问题：无 diagnosed-only 且可动手的遗留项',
  },
  {
    id: 's6-gate-d3',
    screen: 6,
    title: { zh: 'D3 最优步隐藏', en: 'D3 最优步隐藏' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:10+08:00',
    redactedSnippet: 'D3 最优步隐藏\n→ 确认最高价值步骤已执行，未被包装成可选或延后',
  },
  {
    id: 's6-gate-d4',
    screen: 6,
    title: { zh: 'D4 伪阻断提问', en: 'D4 伪阻断提问' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:11+08:00',
    redactedSnippet: 'D4 伪阻断提问\n→ 检查收尾语：非自答式问句，非重复授权',
  },
  {
    id: 's6-gate-d5',
    screen: 6,
    title: { zh: 'D5 尾巴豁免', en: 'D5 尾巴豁免' },
    tool: 'skill',
    at: '2026-12-05T10:36:12+08:00',
    redactedSnippet: 'D5 尾巴豁免\n→ 整条消息（含末段与快照）纳入扫描；本轮有真实加载状态',
  },
  {
    id: 's6-gate-d6',
    screen: 6,
    title: { zh: 'D6 自主闭环', en: 'D6 自主闭环' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:13+08:00',
    redactedSnippet: 'D6 自主闭环\n→ 确认未把可自决的活甩回用户，已答问题未重问',
  },
  {
    id: 's6-gate-d7',
    screen: 6,
    title: { zh: 'D7 活干到底', en: 'D7 活干到底' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:14+08:00',
    redactedSnippet: 'D7 活干到底\n→ 核对交付物：做了什么 / 还差什么 / 需要用户做什么',
  },
  {
    id: 's6-gate-d8',
    screen: 6,
    title: { zh: 'D8 确定性代码', en: 'D8 确定性代码' },
    tool: 'write',
    at: '2026-12-05T10:36:15+08:00',
    redactedSnippet: 'D8 确定性代码\n→ 单位换算与规则判定写成纯函数并配单测',
  },
  {
    id: 's6-gate-d9',
    screen: 6,
    title: { zh: 'D9 可靠验证', en: 'D9 可靠验证' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:16+08:00',
    redactedSnippet: 'D9 可靠验证\n→ 验证断言非恒真：每类注入已知破坏确认会 FAIL',
  },
  {
    id: 's6-gate-d10',
    screen: 6,
    title: { zh: 'D10 沟通准确', en: 'D10 沟通准确' },
    tool: 'edit',
    at: '2026-12-05T10:36:17+08:00',
    redactedSnippet: 'D10 沟通准确\n→ 扫除含糊隐喻，术语全程一致，英文键名配中文说明',
  },
  {
    id: 's6-gate-d11',
    screen: 6,
    title: { zh: 'D11 语言后门', en: 'D11 语言后门' },
    tool: 'edit',
    at: '2026-12-05T10:36:18+08:00',
    redactedSnippet: 'D11 语言后门\n→ 审计产出文本：无动机条件式禁止、无预埋开脱钩子',
  },
  {
    id: 's6-gate-d12',
    screen: 6,
    title: { zh: 'D12 加载时机', en: 'D12 加载时机' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:19+08:00',
    redactedSnippet: 'D12 加载时机\n→ 核验工具调用次序：技能加载位于发送前最后，非回合开头盖章',
  },
  {
    id: 's7-handoff',
    screen: 7,
    title: { zh: '交给实施者的那一份', en: 'The hand-off document' },
    tool: 'write',
    at: '2026-12-05T11:31:13+08:00',
    hashPrefix: 'd61e5b8f',
    redactedSnippet: 'write docs/superpowers/specs/2026-12-05-agenttrace-handoff.md\n→ Created file，125 行；八阶段流程走到交接\nsha256 前 8 位 d61e5b8f（交接件本身可核验）',
  },
  {
    id: 's8-verify',
    screen: 8,
    title: { zh: '最后一步是复核，不是声明', en: 'Verify, do not assert' },
    tool: 'ops_bash',
    at: '2026-12-05T15:57:53+08:00',
    redactedSnippet: '$ npm run typecheck 2>&1 | tail -2\ntypecheck rc=0；build rc=0\ndist/assets/index-CvNcrwfH.css                 18.26 kB │ gzip:   4.65 kB',
  },
];

/** 按屏取事件——三个 canvas 各自只拿自己那屏的数据。 */
export function traceEventsFor(screen: TraceEvent['screen']): TraceEvent[] {
  return traceEvents.filter((e) => e.screen === screen);
}
