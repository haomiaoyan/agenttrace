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
    id: 's6-gate',
    screen: 6,
    title: { zh: '交付前先过闸门', en: 'Pass the gate before delivery' },
    tool: 'skill',
    at: '2026-12-05T10:36:08+08:00',
    redactedSnippet: 'skill delivery-no-pseudoblock\n→ 加载成功，闸门共 12 项（D1–D12）\n无加载状态即整条 HIT；声明「已过」本身不算合规证明',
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
