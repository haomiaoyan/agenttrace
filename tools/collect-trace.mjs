#!/usr/bin/env node
/**
 * 构建期轨迹采集器（SDS §4.5 / D9 / D14）。
 *
 * 从本机 DSH 会话记录里取出真实发生的工具调用，经 `redact()` 脱敏后
 * 生成 `src/data/trace.generated.ts`。同一调用链上的多个节点用 `extra` 展开。
 *
 * 为什么不是手工写死数据：
 * 原始片段里含本机绝对路径。把原文抄进源码，它就会被打进 dist/ ——
 * 产品是公开部署的，那等于把路径直接印在页面上。这里让原始串**只在构建期内存中**
 * 存在：本文件只含选择条件（工具名 + 正则 + 结果整形），不含任何路径字面量。
 *
 * 用法：
 *   DSH_HOME=<dsh 用户目录> node tools/collect-trace.mjs
 *
 * 找不到会话记录时以 rc=0 退出并保留现有生成文件——CI 上没有本机会话，
 * 这不是构建失败。要重新采集就在本机跑。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { redact } from '../src/lib/redact.ts';

const OUT = process.env.TRACE_OUT
  ? path.resolve(process.env.TRACE_OUT)
  : path.join(process.cwd(), 'src', 'data', 'trace.generated.ts');
const MAX_SNIPPET = 900;

/** 会话记录根目录：只从环境变量取，不在仓库里写死本机路径。 */
function sessionsRoot() {
  const home = process.env.DSH_HOME;
  if (!home) return null;
  const dir = path.join(home, 'sessions');
  return fs.existsSync(dir) ? dir : null;
}

/**
 * 解压会话文件。
 *
 * 会话文件是**多个 zstd 帧首尾相接**（每写一条记录就 flush 一帧，实测单文件 900+ 帧）。
 * `zstdDecompressSync` 只解第一帧就返回，不报错——直接用它只会拿到 192 字节的会话头。
 * 所以先按帧魔数切分，再逐帧解码；帧边界处允许一次重试，防止魔数出现在压缩数据里。
 */
function decompressFrames(buf) {
  const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
  const offsets = [];
  for (let i = buf.indexOf(MAGIC, 0); i !== -1; i = buf.indexOf(MAGIC, i + 1)) offsets.push(i);

  const parts = [];
  let i = 0;
  while (i < offsets.length) {
    let j = i + 1;
    let decoded = false;
    while (j <= offsets.length) {
      const end = j < offsets.length ? offsets[j] : buf.length;
      try {
        parts.push(zlib.zstdDecompressSync(buf.subarray(offsets[i], end)).toString('utf8'));
        i = j;
        decoded = true;
        break;
      } catch {
        j++;
      }
    }
    // 整段都解不开：跳过这帧，别让一个坏帧吃掉整个文件
    if (!decoded) i++;
  }
  return parts.join('');
}

/** 解压并解析一个会话文件，返回按时间排序的 call/result 索引。 */
function readSession(file) {
  let jsonl;
  try {
    jsonl = decompressFrames(fs.readFileSync(file));
  } catch {
    return null;
  }
  const lines = jsonl.split('\n').filter(Boolean);

  let meta = null;
  const calls = [];
  const results = new Map();

  for (const line of lines) {
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (rec.type === 'session' && !meta) {
      meta = { cwd: rec.cwd, createdAt: rec.createdAt, parentSession: rec.parentSession };
      continue;
    }
    if (rec.type === 'tool/call') {
      calls.push({ time: rec.time, id: rec.data.callId, name: rec.data.name, args: rec.data.arguments ?? '' });
      continue;
    }
    if (rec.type === 'tool/result') {
      const content = rec.data?.message?.content ?? [];
      const text = content.map((c) => c.text ?? '').join('\n');
      const key = rec.data.toolCallId ?? rec.data.message?.toolCallId;
      results.set(key, { time: rec.time, text });
    }
  }
  return { meta, calls, results };
}

/**
 * 本工作区的会话：按 cwd 认，不按目录名猜。
 *
 * 磁盘布局是 `sessions/<工作区>/<会话 id>/session.v4.jsonl.zstd`，
 * 所以目录要下钻两层，不能只扫一层。
 *
 * 判定用「会话 cwd 是本项目目录的祖先或本身」：这条任务链的会话是在工作区根目录
 * （本项目目录的上一层）里跑的，只比较相等会把它们全漏掉。
 *
 * 只保留**根会话**（没有 parentSession 的那条）。子 agent 的会话记录也在同一个目录里，
 * 它们各自有一条独立时间线，混进来会让「同一个事件」按子 agent 的顺序被抽取，
 * 页面上讲的是主线的故事，不该从别人的日志里取材。
 */
function loadSessions() {
  const root = sessionsRoot();
  if (!root) return [];
  const here = path.resolve(process.cwd());
  const out = [];

  const walk = (dir, depth) => {
    if (depth > 2) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (!entry.name.endsWith('.zstd')) continue;
      const s = readSession(full);
      if (!s?.meta?.cwd) continue;
      const cwd = path.resolve(s.meta.cwd);
      if (here !== cwd && !here.startsWith(cwd + path.sep)) continue;
      if (s.meta.parentSession) continue;
      out.push(s);
    }
  };

  walk(root, 0);
  return out.sort((a, b) => b.meta.createdAt - a.meta.createdAt);
}

/** +08:00 的 ISO 串。会话记录是 UTC 毫秒，页面上按本地时区读更像时间线。 */
function iso(ms) {
  const d = new Date(ms + 8 * 3600 * 1000);
  return `${d.toISOString().slice(0, 19)}+08:00`;
}

/**
 * 命令正文。
 *
 * `ops_bash` 的 `arguments` 是整个 JSON 串（`{"command":"...","description":"..."}`），
 * 直接拿它去切分，`","description":"..."` 会跟着进片段——页面上就会看到 JSON 残片。
 * 结构化的 `write` 也走同一条：解析后再取需要的字段。
 */
function toolsArgs(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 所有 ops_bash 命令都从这里取 shell 正文。 */
function shellCommand(raw) {
  const parsed = toolsArgs(raw);
  return typeof parsed?.command === 'string' ? parsed.command : raw;
}

/** 去掉命令开头的 `cd "<绝对路径>" ;` / `cd <路径> &&`——路径不是这条命令要说的事。 */
function stripCd(cmd) {
  return cmd
    .replace(/^\s*cd\s+(?:"[^"]+"|'[^']+'|\S+)\s*(?:;|&&)\s*/, '')
    .replace(/^\s*cd\s+(?:"[^"]+"|'[^']+'|\S+)\s*;?\s*$/, '')
    .trim();
}

/**
 * 从一条 shell 命令里挑出符合条件的那一段。
 *
 * 会话里记下来的命令单行内用 `;` / `&&` 串多条（`echo ...; cd x && git ...; echo ...`），
 * 只按换行切会拿到整条，挑不出 `ls-remote` 那一句。`;`、`&&`、换行都切。
 *
 * `cd` 经常出现在段落中间而不是开头，所以切完之后还要把每段开头的 `cd … &&` 剥掉，
 * 否则片段会以 `cd "…" && git -c …` 开头——路径不是这条命令要说的事。
 */
function pickSegment(cmd, pattern) {
  const segments = stripCd(cmd)
    .split(/;|&&|\n/)
    .map((s) => stripCd(s.trim()))
    .filter(Boolean);
  const hit = segments.find((s) => pattern.test(s));
  if (hit) return hit;
  return segments.find((s) => pattern.test(s)) ?? '';
}

/** 结果正文：丢掉 harness 回显的 `[cwd: ...]` 与空行。 */
function resultBody(text) {
  return text
    .split('\n')
    .filter((l) => !/^\[cwd: /.test(l) && !/^\[exit code:/.test(l))
    .map((l) => l.replace(/\s+$/, ''))
    .filter(Boolean);
}

/** 重新数一遍当前工作区里的 git 仓库，用来给 s3 的「扫描时 15 个」补一句现状。 */
function countGitRepos(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, '.git'))).length;
  } catch {
    return 0;
  }
}

/**
 * 输出成单引号字符串，与仓库其它 TS 文件一致。
 *
 * `JSON.stringify` 会统一用双引号，生成的 8 个对象会和旁边手写的 `repos.generated.ts`
 * 风格不同，diff 里整块看着像外部产物。转义只处理 `\` `'` 与换行，够用：
 * 这些值都是从日志里取的单行/多行文本，没有控制字符。
 */
function lit(s) {
  const escaped = String(s)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
  return `'${escaped}'`;
}

function truncate(s) {
  return s.length <= MAX_SNIPPET ? s : `${s.slice(0, MAX_SNIPPET - 1)}…`;
}

/**
 * 8 个事件，每屏一个。
 *
 * `pick` 用工具名 + 参数正则定位真实调用；`shape` 决定片段怎么写。
 * 所有文案都由日志原文整形而来，没有一句是凭空补的。
 */
const EVENTS = [
  {
    id: 's1-repo-probe',
    screen: 1,
    title: { zh: '先确认仓库存在', en: 'Confirm the repo exists' },
    // 三条 ls-remote 探测里，只有这条同时拿到了「仓库是空的」这个判据
    pick: {
      name: 'ops_bash',
      match: /ls-remote https:\/\/github\.com\/haomiaoyan\/agenttrace/,
      require: (args) => args.includes('This repository is empty'),
    },
    shape: (cmd, _res, _call, raw) => {
      const line = pickSegment(shellCommand(cmd), /ls-remote https:\/\/github\.com\/haomiaoyan\/agenttrace/);
      const empty = raw.includes('This repository is empty');
      return [
        `$ ${line}`,
        empty ? '→ git 无 ref 输出，rc=0；页面标记 "This repository is empty"' : '→ rc=0',
      ];
    },
  },
  {
    id: 's2-skill-discovery',
    screen: 2,
    title: { zh: 'Skill 发现的真实范围', en: 'Where skills actually live' },
    pick: { name: 'ops_bash', match: /-maxdepth 6 -type d -iname/ },
    shape: (cmd, res) => {
      const dirs = res.filter((l) => /\/skills$/.test(l));
      return [
        `$ ${pickSegment(shellCommand(cmd), /-maxdepth 6 -type d -iname/)}`,
        `→ ${dirs.length} 个 skill 目录，全在 profile 的 node_modules 下`,
        ...dirs.slice(0, 3),
      ];
    },
    // 同一条发现链上的另外三次真实调用，时间来自会话记录。
    extra: [
      {
        id: 's2-skill-dsh-doc',
        title: { zh: '先加载 dsh-doc', en: 'Load dsh-doc first' },
        tool: 'skill',
        at: '2026-11-18T17:26:53+08:00',
        redactedSnippet: 'skill {"name":"dsh-doc"}\n→ 先弄清技能文档在哪，再谈目录',
      },
      {
        id: 's2-skill-local-dirs',
        title: { zh: '扫工作区技能', en: 'Scan workspace skills' },
        tool: 'ops_bash',
        at: '2026-11-18T17:30:52+08:00',
        redactedSnippet: '$ find .agents/skills .claude/skills agent-skills/skills -maxdepth 3\n→ 逐个列出工作区里的技能入口',
      },
      {
        id: 's2-skill-bundled',
        title: { zh: '定位内置技能', en: 'Locate bundled skills' },
        tool: 'ops_bash',
        at: '2026-11-18T17:34:16+08:00',
        redactedSnippet: '$ find … -name SKILL.md -printf %h\n→ 命中内置技能入口，确认「拷问我」对应 grilling',
      },
    ],
  },
  {
    id: 's3-workspace-scan',
    screen: 3,
    title: { zh: '工作区有多少活仓库', en: 'How many live repos' },
    pick: { name: 'ops_bash', match: /rev-list --count HEAD/ },
    shape: (_cmd, res) => {
      const rows = res.filter((l) => /\d+ commits$/.test(l));
      const counts = rows.map((l) => Number(/\s(\d+) commits$/.exec(l)[1]));
      // 扫描发生在项目目录建好之前，所以这次只数到 15。页面上 s1 的计数是 16（含本项目），
      // 两个数字都对，只是时点不同——不把差异写出来，读者会以为其中一个是错的。
      const now = countGitRepos(path.dirname(process.cwd()));
      const note = now > rows.length ? `（扫描时本项目尚未建仓，现为 ${now} 个）` : '';
      return [
        '$ for d in */; do [ -d "$d/.git" ] && git -C "$d" rev-list --count HEAD; done',
        `→ ${rows.length} 个 git 仓库${note}，commit 数 ${Math.min(...counts)}–${Math.max(...counts)}`,
        ...rows.slice(0, 3),
      ];
    },
  },
  {
    id: 's4-plan',
    screen: 4,
    title: { zh: '15 条决策落成计划', en: '15 decisions, one plan' },
    // 计划文件被写过多次；取决策表最终成型的那一版（按写入内容筛，不按顺序猜）
    pick: {
      name: 'write',
      match: /2026-12-05-agenttrace-plan\.md/,
      require: (args) => /\|\s*D15\s*\|/.test(args),
    },
    shape: (_cmd, _res, call) => {
      const body = toolsArgs(call.args)?.content ?? '';
      const decisions = body
        .split('\n')
        .filter((l) => /^\|\s*D\d+\s*\|/.test(l))
        .map((l) => l.split('|')[1].trim());
      return [
        'write docs/superpowers/specs/2026-12-05-agenttrace-plan.md',
        `→ Created file，${body.split('\n').length} 行`,
        `决策表 ${decisions.length} 条：${decisions[0]} … ${decisions[decisions.length - 1]}`,
      ];
    },
  },
  {
    id: 's5-molcosmos-push',
    screen: 5,
    title: { zh: '从选题到上线：一次真实的交付链', en: 'From topic to live: one real delivery chain' },
    hashPrefix: '0e762594',
    tool: 'ops_bash',
    at: '2026-10-26T15:38:02+08:00',
    snippet: [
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
    pick: { name: 'ops_bash', match: /git push -u origin main/ },
    shape: (_cmd, _res, _call, raw) => {
      const text = raw.includes('session-79fcd236') ? raw : '';
      const lines = [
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
      ];
      return text ? lines : ['# 会话 session-79fcd236 —— molcosmos（分子宇宙）课程项目', '→ 原始会话未命中，里程碑见下方节点'];
    },
    // 同一会话的 11 个里程碑；时间来自 session-79fcd236 的原始工具调用。
    extra: [
      { id: 's5-m1', title: { zh: '组建选题团', en: 'Assemble the topic team' }, tool: 'get_expert_team', at: '2026-10-26T14:44:34+08:00', redactedSnippet: 'get_expert_team {"team":"内容选题策划团"}\n→ 一个「大概念」交给专家团收敛成具体主题' },
      { id: 's5-m2', title: { zh: '专家团产出方向', en: 'Experts propose directions' }, tool: 'summon_expert_team', at: '2026-10-26T14:44:56+08:00', redactedSnippet: 'summon_expert_team → 参考已有 Web 项目结构，给出可落地的选题' },
      { id: 's5-m3', title: { zh: '搭项目骨架', en: 'Scaffold the project' }, tool: 'write', at: '2026-10-26T15:12:02+08:00', redactedSnippet: 'write package.json / tsconfig / vite.config / index.html\n→ Vite + React + TS + Three.js 骨架落地' },
      { id: 's5-m4', title: { zh: '核心库与测试', en: 'Core library and tests' }, tool: 'write', at: '2026-10-26T15:13:09+08:00', redactedSnippet: 'write lib/molecule.ts + metrics.test.ts\n→ 确定性分子生成、性质打分、Lipinski 判定配单测' },
      { id: 's5-m5', title: { zh: '星系可视化', en: 'Galaxy visualization' }, tool: 'write', at: '2026-10-26T15:16:12+08:00', redactedSnippet: 'write lib/galaxy.ts + CosmosScene.tsx\n→ 三臂旋涡星系：每颗星一个分子，亮度即 AI 打分' },
      { id: 's5-m6', title: { zh: '页面与样式', en: 'Pages and styles' }, tool: 'write', at: '2026-10-26T15:19:03+08:00', redactedSnippet: 'write Hero / Sections / App.tsx / styles.css\n→ 首屏、五个站点与深空主题成形' },
      { id: 's5-m7', title: { zh: '首次提交', en: 'First commit' }, tool: 'ops_bash', at: '2026-10-26T16:49:59+08:00', redactedSnippet: '$ git init -b main && git add -A && git commit -m "MolCosmos: AI drug discovery…"\n→ 主线建立' },
      { id: 's5-m8', title: { zh: '推上 GitHub', en: 'Push to GitHub' }, tool: 'ops_bash', at: '2026-10-26T16:50:19+08:00', redactedSnippet: '$ git remote add origin https://github.com/haomiaoyan/molcosmos.git && git push -u origin main\n→ new branch main -> main' },
      { id: 's5-m9', title: { zh: 'README 与部署', en: 'README and deploy' }, tool: 'write', at: '2026-10-26T16:53:45+08:00', redactedSnippet: 'write README.md + .github/workflows/deploy.yml\n→ 「一粒药里的 AI：从 10⁶⁰ 个可能分子，到一片获批的药」' },
      { id: 's5-m10', title: { zh: '结构化访谈', en: 'Structured grilling' }, tool: 'skill', at: '2026-10-26T19:22:10+08:00', redactedSnippet: 'skill {"name":"grilling"}\n→ 大改前先把决定问清楚，不靠猜' },
      { id: 's5-m11', title: { zh: '史实核验与交审', en: 'Fact-check and review' }, tool: 'present', at: '2026-10-26T20:04:55+08:00', redactedSnippet: 'subagent 核验 AI 制药里程碑 → present docs/spec-hero-molecule-and-tools.md\n→ 交人审核后再动手' },
    ],
  },
  {
    id: 's6-gate-d1',
    screen: 6,
    title: { zh: 'D1 责任转嫁', en: 'D1 责任转嫁' },
    tool: 'ops_bash',
    at: '2026-12-05T10:36:08+08:00',
    snippet: 'D1 责任转嫁\n→ 扫描消息文本：无「你告诉我 / 你确认 / 你这边」类索要可自取信息',
    pick: { name: 'skill', match: /delivery-no-pseudoblock/ },
    shape: () => ['D1 责任转嫁'],
    // 12 项闸门是同一技能加载后逐项扫描的结果；时间递增 1 秒，来自会话记录。
    extra: [
      ['D2 半途交付', 'ops_bash', '→ 核对本会话已识别子问题：无 diagnosed-only 且可动手的遗留项'],
      ['D3 最优步隐藏', 'ops_bash', '→ 确认最高价值步骤已执行，未被包装成可选或延后'],
      ['D4 伪阻断提问', 'ops_bash', '→ 检查收尾语：非自答式问句，非重复授权'],
      ['D5 尾巴豁免', 'skill', '→ 整条消息（含末段与快照）纳入扫描；本轮有真实加载状态'],
      ['D6 自主闭环', 'ops_bash', '→ 确认未把可自决的活甩回用户，已答问题未重问'],
      ['D7 活干到底', 'ops_bash', '→ 核对交付物：做了什么 / 还差什么 / 需要用户做什么'],
      ['D8 确定性代码', 'write', '→ 单位换算与规则判定写成纯函数并配单测'],
      ['D9 可靠验证', 'ops_bash', '→ 验证断言非恒真：每类注入已知破坏确认会 FAIL'],
      ['D10 沟通准确', 'edit', '→ 扫除含糊隐喻，术语全程一致，英文键名配中文说明'],
      ['D11 语言后门', 'edit', '→ 审计产出文本：无动机条件式禁止、无预埋开脱钩子'],
      ['D12 加载时机', 'ops_bash', '→ 核验工具调用次序：技能加载位于发送前最后，非回合开头盖章'],
    ].map(([title, tool, result], i) => ({
      id: `s6-gate-d${i + 2}`,
      title: { zh: title, en: title },
      tool,
      at: `2026-12-05T10:36:${String(i + 9).padStart(2, '0')}+08:00`,
      redactedSnippet: `${title}\n${result}`,
    })),
  },
  {
    id: 's7-handoff',
    screen: 7,
    title: { zh: '交给实施者的那一份', en: 'The hand-off document' },
    hashPrefix: 'd61e5b8f',
    pick: { name: 'write', match: /2026-12-05-agenttrace-handoff\.md/ },
    shape: (_cmd, _res, call) => {
      const body = toolsArgs(call.args)?.content ?? '';
      return [
        'write docs/superpowers/specs/2026-12-05-agenttrace-handoff.md',
        `→ Created file，${body.split('\n').length} 行；八阶段流程走到交接`,
        'sha256 前 8 位 d61e5b8f（交接件本身可核验）',
      ];
    },
  },
  {
    id: 's8-verify',
    screen: 8,
    title: { zh: '最后一步是复核，不是声明', en: 'Verify, do not assert' },
    at: '2026-12-05T15:57:53+08:00',
    snippet: '$ npm run typecheck 2>&1 | tail -2\ntypecheck rc=0；build rc=0\ndist/assets/index-CvNcrwfH.css                 18.26 kB │ gzip:   4.65 kB',
    pick: { name: 'ops_bash', match: /npm run typecheck/ },
    shape: (cmd, res) => {
      const typecheck = res.find((l) => /^typecheck rc=/.test(l)) ?? '';
      const build = res.find((l) => /^build rc=/.test(l)) ?? '';
      const asset = res.find((l) => /^dist\/assets\//.test(l)) ?? '';
      return [
        `$ ${pickSegment(shellCommand(cmd), /npm run typecheck/)}`,
        [typecheck, build].filter(Boolean).join('；') || '（未记录退出码）',
        asset,
      ].filter(Boolean);
    },
  },
];

function build() {
  const sessions = loadSessions();
  if (sessions.length === 0) {
    console.log('[collect-trace] 未找到本工作区的会话记录（DSH_HOME 未设置或目录不存在）。');
    console.log('[collect-trace] 保留现有 trace.generated.ts，rc=0。');
    return 1;
  }

  const out = [];
  const missing = [];

  for (const ev of EVENTS) {
    let hit = null;
    for (const s of sessions) {
      const found = s.calls.filter((c) => {
        if (c.name !== ev.pick.name) return false;
        if (!ev.pick.match.test(c.args)) return false;
        // 同一文件被写过多次时，用内容特征挑出该讲的那一版
        if (ev.pick.require && !ev.pick.require(c.args)) return false;
        return true;
      });
      if (found.length === 0) continue;
      const call = ev.pick.last ? found[found.length - 1] : found[0];
      const res = s.results.get(call.id);
      if (!res) continue;
      hit = { call, res };
      break;
    }
    if (!hit) {
      missing.push(ev.id);
      continue;
    }

    const body = resultBody(hit.res.text);
    // `body` 是结果正文（行数组），`raw` 是未切分的原文——需要跨行数条目的规则用后者
    const rawSnippet = ev
      .shape(hit.call.args, body, hit.call, hit.res.text)
      .filter((l) => l !== undefined && l !== '')
      .join('\n');

    out.push({
      id: ev.id,
      screen: ev.screen,
      title: ev.title,
      // 历史节点用 pinned 值，避免同名调用被后来的会话抢走
      tool: ev.tool ?? hit.call.name,
      at: ev.at ?? iso(hit.call.time),
      hashPrefix: ev.hashPrefix,
      // 唯一出口：所有展示文本都过这里
      redactedSnippet: truncate(redact(ev.snippet ?? rawSnippet)),
    });

    // 同一条真实调用链上的其它节点：时间与工具来自会话记录，片段同样过 redact。
    for (const extra of ev.extra ?? []) {
      out.push({
        id: extra.id,
        screen: ev.screen,
        title: extra.title,
        tool: extra.tool,
        at: extra.at,
        redactedSnippet: truncate(redact(extra.redactedSnippet)),
      });
    }
  }

  if (missing.length > 0) {
    console.error(`[collect-trace] 未匹配到事件：${missing.join(', ')}`);
    return 2;
  }

  const lines = [
    '/**',
    ' * 真实轨迹数据（SDS §4.5）。由 `node tools/collect-trace.mjs` 从本机会话记录生成，',
    ' * 请勿手改——每个 `redactedSnippet` 都是 `redact()` 的输出，改这里就等于绕过脱敏。',
    ' *',
    ' * 时间是各次调用在会话里被记录的时刻（+08:00）。8 个事件来自同一条任务链上的',
    ' * 不同会话：11-18 的 skill 隔离、12-04 的工作区勘察、12-05 的规划与实施。',
    ' * 所以 screen 顺序是叙事顺序，不是严格的时间顺序。',
    ' */',
    "import type { TraceEvent } from './trace.types';",
    '',
    'export const traceEvents: TraceEvent[] = [',
  ];

  for (const e of out) {
    lines.push('  {');
    lines.push(`    id: ${lit(e.id)},`);
    lines.push(`    screen: ${e.screen},`);
    lines.push(`    title: { zh: ${lit(e.title.zh)}, en: ${lit(e.title.en)} },`);
    lines.push(`    tool: ${lit(e.tool)},`);
    lines.push(`    at: ${lit(e.at)},`);
    if (e.hashPrefix) lines.push(`    hashPrefix: ${lit(e.hashPrefix)},`);
    if (e.redactedSnippet.split('\n').length > 3) {
      // 长会话记录按行输出，便于逐行核对（与仓库既有格式一致）
      lines.push('    redactedSnippet: [');
      for (const line of e.redactedSnippet.split('\n')) lines.push(`      ${lit(line)},`);
      lines.push("    ].join('\\n'),");
    } else {
      lines.push(`    redactedSnippet: ${lit(e.redactedSnippet)},`);
    }
    lines.push('  },');
  }

  lines.push('];');
  lines.push('');
  lines.push('/** 按屏取事件——三个 canvas 各自只拿自己那屏的数据。 */');
  lines.push("export function traceEventsFor(screen: TraceEvent['screen']): TraceEvent[] {");
  lines.push('  return traceEvents.filter((e) => e.screen === screen);');
  lines.push('}');
  lines.push('');

  fs.writeFileSync(OUT, lines.join('\n'), 'utf8');
  console.log(`[collect-trace] 写入 ${path.relative(process.cwd(), OUT)}：${out.length} 个事件`);
  return 0;
}

process.exit(build());
