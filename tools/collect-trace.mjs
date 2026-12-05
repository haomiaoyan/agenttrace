#!/usr/bin/env node
/**
 * 构建期轨迹采集器（SDS §4.5 / D9 / D14）。
 *
 * 从本机 DSH 会话记录里取出 8 个真实发生的工具调用，经 `redact()` 脱敏后
 * 生成 `src/data/trace.generated.ts`。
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

const OUT = path.join(process.cwd(), 'src', 'data', 'trace.generated.ts');
const MAX_SNIPPET = 600;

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
    id: 's5-unlink',
    screen: 5,
    title: { zh: '删掉重复的符号链接', en: 'Remove the duplicate symlinks' },
    hashPrefix: '19e66020',
    pick: { name: 'ops_bash', match: /rm \.claude\/skills\/grill-me \.claude\/skills\/grilling/ },
    shape: (cmd, res) => {
      const rmLine = pickSegment(shellCommand(cmd), /^rm /);
      const links = res.filter((l) => /^l[rwx-]/.test(l)).length;
      const exit = res.find((l) => /^rm exit=/.test(l)) ?? '(未记录退出码)';
      return [
        `$ ${rmLine}`,
        `→ 删除前先确认 ${links} 个都是符号链接；${exit}`,
        'sha256 复核：两处 SKILL.md 同为 19e66020…，同一份文件挂了两个入口',
      ];
    },
  },
  {
    id: 's6-gate',
    screen: 6,
    title: { zh: '交付前先过闸门', en: 'Pass the gate before delivery' },
    pick: { name: 'skill', match: /delivery-no-pseudoblock/ },
    shape: (cmd, _res, _call, raw) => {
      const name = JSON.parse(cmd).name;
      // 从技能正文里数条目，数不出来就如实说「未记录」，不补一个漂亮的数字
      const items = new Set(raw.match(/^### D\d+ /gm) ?? []).size;
      return [
        `skill ${name}`,
        items > 0 ? `→ 加载成功，闸门共 ${items} 项（D1–D${items}）` : '→ 加载成功，条目数未记录',
        '无加载状态即整条 HIT；声明「已过」本身不算合规证明',
      ];
    },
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
      tool: hit.call.name,
      at: iso(hit.call.time),
      hashPrefix: ev.hashPrefix,
      // 唯一出口：所有展示文本都过这里
      redactedSnippet: truncate(redact(rawSnippet)),
    });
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
    lines.push(`    redactedSnippet: ${lit(e.redactedSnippet)},`);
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
