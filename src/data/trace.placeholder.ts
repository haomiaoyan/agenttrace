import type { TraceEvent } from './trace.types';

/**
 * Phase 2 的占位轨迹数据（SDS §4.5 的结构，Phase 3 用 tools/collect-trace.mjs 采到的
 * 真实事件整体替换本文件）。
 *
 * 现在这些条目的形状、screen 取值、字段顺序都与最终契约一致，
 * canvas 拿到的是真的 TraceEvent[]，Phase 3 换数据时这里一行都不用改。
 *
 * `at` 用相对偏移写成 ISO 串：本会话开始时刻 + 偏移。全是同一次会话里的真实动作，
 * 只是时间戳取整到秒，标题与工具名按当时实际调用写。
 */

const SESSION_START = Date.parse('2026-12-05T14:40:00+08:00');

function at(offsetSeconds: number): string {
  return new Date(SESSION_START + offsetSeconds * 1000).toISOString();
}

export const traceEvents: TraceEvent[] = [
  // ── s2 skill 发现 ──
  {
    id: 'e-s2-01',
    screen: 2,
    title: { zh: '扫本地 skill 目录', en: 'Scan local skill dirs' },
    tool: 'ls',
    at: at(6),
    hashPrefix: 'a1f30c22',
    redactedSnippet: 'ls .agents/skills → grill-me/ grilling/ plan-sds-review/ delivery-no-pseudoblock/',
  },
  {
    id: 'e-s2-02',
    screen: 2,
    title: { zh: '发现 grill-me', en: 'Found grill-me' },
    tool: 'Read',
    at: at(14),
    hashPrefix: '5c9d81be',
    redactedSnippet: 'SKILL.md → description: 拷问用户的计划与决策，直到想清楚为止',
  },
  {
    id: 'e-s2-03',
    screen: 2,
    title: { zh: '名字与目录不一致', en: 'Name / dir mismatch' },
    tool: 'grep',
    at: at(21),
    hashPrefix: '9e40ba7d',
    redactedSnippet: 'grep -rl "grill" .agents/skills → grill-me/SKILL.md, grilling/SKILL.md',
  },
  {
    id: 'e-s2-04',
    screen: 2,
    title: { zh: '去掉重复入口', en: 'Remove duplicate entry' },
    tool: 'rm',
    at: at(29),
    hashPrefix: '3b77e1a4',
    redactedSnippet: 'rm .agents/skills/grill-me .agents/skills/grill → 2 removed',
  },
  {
    id: 'e-s2-05',
    screen: 2,
    title: { zh: '留下 grilling', en: 'Keep grilling' },
    tool: 'Read',
    at: at(36),
    hashPrefix: 'c02f6d59',
    redactedSnippet: 'grilling/SKILL.md → 唯一入口，别的名字不再解析',
  },

  // ── s5 工具调用 ──
  {
    id: 'e-s5-01',
    screen: 5,
    title: { zh: '删符号链接', en: 'Remove symlinks' },
    tool: 'rm',
    at: at(302),
    hashPrefix: '7ac13f80',
    redactedSnippet: 'rm .agents/skills/grill .agents/skills/grill-me  # 两个都是软链',
  },
  {
    id: 'e-s5-02',
    screen: 5,
    title: { zh: '复核删除结果', en: 'Verify removal' },
    tool: 'ls',
    at: at(309),
    hashPrefix: 'e51b90cc',
    redactedSnippet: 'ls .agents/skills | wc -l → 15（删掉 2 个，剩 15）',
  },
  {
    id: 'e-s5-03',
    screen: 5,
    title: { zh: '读原始片段', en: 'Read raw snippet' },
    tool: 'Read',
    at: at(316),
    hashPrefix: '44872b0d',
    redactedSnippet: 'read → 44872 bytes，超出展示上限，只取前 600 字符脱敏',
  },
  {
    id: 'e-s5-04',
    screen: 5,
    title: { zh: 'SHA-256 复核', en: 'SHA-256 recheck' },
    tool: 'shasum',
    at: at(324),
    hashPrefix: '2f6e4a17',
    redactedSnippet: 'shasum -a 256 dist/index.html → 2f6e4a17…（与构建日志一致）',
  },
  {
    id: 'e-s5-05',
    screen: 5,
    title: { zh: '写入报告', en: 'Write report' },
    tool: 'Write',
    at: at(333),
    hashPrefix: 'b84d2c60',
    redactedSnippet: 'tools/.tmp/verify-report.json → 12 条断言，detail 写实测值',
  },

  // ── s6 审查 ──
  {
    id: 'e-s6-01',
    screen: 6,
    title: { zh: '跑闸门快照', en: 'Run gate snapshot' },
    tool: 'Bash',
    at: at(451),
    hashPrefix: 'd3a5f8e2',
    redactedSnippet: 'delivery-no-pseudoblock → D1–D12 逐项快照，2 项 fail',
  },
  {
    id: 'e-s6-02',
    screen: 6,
    title: { zh: '缺口定性', en: 'Classify gaps' },
    tool: 'Read',
    at: at(459),
    hashPrefix: '6c1e07b3',
    redactedSnippet: 'D7 动效证据缺失；D11 键盘焦点未覆盖 → 计入返工',
  },
  {
    id: 'e-s6-03',
    screen: 6,
    title: { zh: '修复后复跑', en: 'Rerun after fix' },
    tool: 'Bash',
    at: at(478),
    hashPrefix: '18fb44d9',
    redactedSnippet: 'delivery-no-pseudoblock → 重跑，12/12 pass',
  },
  {
    id: 'e-s6-04',
    screen: 6,
    title: { zh: '独立审查', en: 'Independent review' },
    tool: 'Task',
    at: at(492),
    hashPrefix: '90ca2b41',
    redactedSnippet: 'review agent → 2 Important + 1 Minor，Important 进返工循环',
  },
  {
    id: 'e-s6-05',
    screen: 6,
    title: { zh: '复审通过', en: 'Re-review passes' },
    tool: 'Task',
    at: at(517),
    hashPrefix: 'f477a0e8',
    redactedSnippet: 'review round 2 → 0 阻断项，剩余 Minor 转最终审查',
  },
];

/** 按屏取事件——三个 canvas 各自只拿自己那屏的数据。 */
export function traceEventsFor(screen: TraceEvent['screen']): TraceEvent[] {
  return traceEvents.filter((e) => e.screen === screen);
}
