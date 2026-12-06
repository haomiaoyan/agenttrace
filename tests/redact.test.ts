import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { redact, REDACTION_RULE_IDS } from '../src/lib/redact';
import { traceEvents, traceEventsFor } from '../src/data/trace.generated';

/**
 * 脱敏单测（SDS §4.3 / §6.1）。
 *
 * 重点不只是「每条规则能替换」，而是**顺序**：规则 6 必须排在规则 7 之前，
 * 三条具体路径必须排在通用盘符路径之前。顺序错了不会抛错，只会留下半截线索，
 * 所以这里用完整串的断言把它钉住。
 */

describe('redact — 9 条规则', () => {
  it('规则 1：本机工作区 → ~/workspace', () => {
    expect(redact('D:\\ai项目（自用）\\agenttrace')).toBe('~/workspace/agenttrace');
    expect(redact('D:\\ai项目（自用）')).toBe('~/workspace');
    // MSYS 的正斜杠写法也是同一个位置，本会话两种都敲过
    expect(redact('cd /d/ai项目（自用）')).toBe('cd ~/workspace');
  });

  it('规则 2：DSH 用户目录 → ~/.dsh', () => {
    expect(redact('D:\\dsh-home\\storages')).toBe('~/.dsh/storages');
    expect(redact('/d/dsh-home/sessions')).toBe('~/.dsh/sessions');
  });

  it('规则 3：DSH 安装目录 → ~/.dsh-install', () => {
    expect(redact('D:\\deepseek--harness\\resources')).toBe('~/.dsh-install/resources');
    expect(redact('/d/deepseek--harness/resources/app.asar')).toBe(
      '~/.dsh-install/resources/app.asar',
    );
  });

  it('规则 4：其它盘符路径 → ~/path', () => {
    expect(redact('D:\\Other\\path')).toBe('~/path');
    expect(redact('C:\\Users\\someone\\Desktop')).toBe('~/path');
  });

  it('规则 5：用户名大小写不敏感', () => {
    expect(redact('lenovo')).toBe('<user>');
    expect(redact('LENOVO')).toBe('<user>');
    expect(redact('C:/Users/Lenovo/AppData')).toBe('~/path');
  });

  it('规则 6：完整代理串 → <proxy>', () => {
    expect(redact('127.0.0.1:26520')).toBe('<proxy>');
    expect(redact('http://127.0.0.1:26520')).toBe('http://<proxy>');
  });

  it('规则 7：裸端口 → <proxy>', () => {
    expect(redact('port 26520 listening')).toBe('port <proxy> listening');
  });

  it('规则 8：IP 字面量 → <ip>', () => {
    expect(redact('18.163.6.199')).toBe('<ip>');
    // 按字面量匹配，不是泛化 IPv4：127.0.0.1 不在规则 8 的射程内
    expect(redact('127.0.0.1')).toBe('127.0.0.1');
  });

  it('规则 9：token / 凭据 → <redacted>', () => {
    expect(redact('ghp_abcdef123456')).toBe('<redacted>');
    expect(redact('Authorization: Bearer abc.def-ghi_jkl')).toBe('Authorization: <redacted>');
    expect(redact('Bearer xyz')).toBe('<redacted>');
  });
});

describe('redact — 顺序陷阱', () => {
  it('完整代理串在裸端口之前：127.0.0.1:26520 → <proxy>，不是 127.0.0.1:<proxy>', () => {
    expect(redact('127.0.0.1:26520')).toBe('<proxy>');
    // 反例形态：如果顺序颠倒，结果会是这个
    expect(redact('127.0.0.1:26520')).not.toBe('127.0.0.1:<proxy>');
  });

  it('具体路径在通用盘符之前：D:\\dsh-home 不长成 ~/path', () => {
    expect(redact('D:\\dsh-home')).toBe('~/.dsh');
    expect(redact('D:\\dsh-home')).not.toBe('~/path');
    expect(redact('D:\\deepseek--harness\\x')).toBe('~/.dsh-install/x');
    expect(redact('D:\\ai项目（自用）\\y')).toBe('~/workspace/y');
  });

  it('规则表顺序就是文档里的顺序', () => {
    expect(REDACTION_RULE_IDS).toEqual([
      'workspace',
      'dsh-home',
      'dsh-install',
      'drive',
      'user',
      'proxy',
      'port',
      'ip',
      'token',
    ]);
    // 代理串必须排在裸端口和 IP 前面，路径三条必须排在通用盘符前面
    expect(REDACTION_RULE_IDS.indexOf('proxy')).toBeLessThan(REDACTION_RULE_IDS.indexOf('port'));
    expect(REDACTION_RULE_IDS.indexOf('drive')).toBeGreaterThan(
      REDACTION_RULE_IDS.indexOf('dsh-home'),
    );
    expect(REDACTION_RULE_IDS.indexOf('drive')).toBeGreaterThan(
      REDACTION_RULE_IDS.indexOf('dsh-install'),
    );
  });
});

describe('redact — 不该动的东西', () => {
  it('空串原样返回', () => {
    expect(redact('')).toBe('');
  });

  it('没有敏感词的普通文本原样返回', () => {
    const samples = [
      'rm .claude/skills/grill-me .claude/skills/grilling  ->  exit=0',
      'git status --short',
      'hashPrefix 19e66020',
      'D1–D15 决策表保留原样',
      'npm run typecheck rc=0',
    ];
    for (const s of samples) expect(redact(s)).toBe(s);
  });

  it('工具名、决策 ID、hash 前缀都保留', () => {
    expect(redact('ops_bash D7 19e66020')).toBe('ops_bash D7 19e66020');
  });

  it('URL 不被当成盘符路径吃掉', () => {
    // `https://` 里的 `s:/` 曾会被通用盘符规则匹配，整条 URL 变成 http~/path
    expect(redact('https://github.com/haomiaoyan/agenttrace')).toBe(
      'https://github.com/haomiaoyan/agenttrace',
    );
  });

  it('纯函数：不改输入，多次调用结果一致', () => {
    const input = 'D:\\ai项目（自用）\\x 26520 lenovo';
    const copy = String(input);
    const a = redact(input);
    const b = redact(input);
    expect(input).toBe(copy);
    expect(a).toBe(b);
    expect(a).toBe('~/workspace/x <proxy> <user>');
  });
});

describe('traceEvents — 真实数据契约', () => {
  it('覆盖全部 8 屏，且至少有一个屏带多个事件（节点图需要多节点）', () => {
    // 不锁死总数：s6 的闸门有 12 项，就是 12 个节点。
    // 契约是「8 屏都有数据」而不是「总数恰好 8」。
    expect(new Set(traceEvents.map((e) => e.screen)).size).toBe(8);
    expect([...new Set(traceEvents.map((e) => e.screen))].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    const byScreen = new Map<number, number>();
    for (const e of traceEvents) byScreen.set(e.screen, (byScreen.get(e.screen) ?? 0) + 1);
    expect(Math.max(...byScreen.values())).toBeGreaterThan(1);
  });

  it('id 唯一，字段齐全，at 是 ISO 8601', () => {
    expect(new Set(traceEvents.map((e) => e.id)).size).toBe(traceEvents.length);
    for (const e of traceEvents) {
      expect(e.id).toBeTruthy();
      expect(e.tool).toBeTruthy();
      expect(e.title.zh).toBeTruthy();
      expect(e.title.en).toBeTruthy();
      expect(e.redactedSnippet).toBeTruthy();
      expect(Number.isNaN(Date.parse(e.at))).toBe(false);
      // +08:00 形式，保留时序
      expect(e.at).toMatch(/\+08:00$/);
    }
  });

  it('redactedSnippet 不超过 900 字符', () => {
    // s5 是一段多行会话时间线，信息密度高于单条命令，上限放宽到 900。
    for (const e of traceEvents) expect(e.redactedSnippet.length).toBeLessThanOrEqual(900);
  });

  it('每条片段都是 redact() 的不动点（不再是原始串）', () => {
    // 生成器唯一的出口就是 redact()；如果某条被手改回原始串，这里会失败
    for (const e of traceEvents) {
      expect(redact(e.redactedSnippet)).toBe(e.redactedSnippet);
      expect(e.redactedSnippet).not.toContain('D:\\');
      expect(e.redactedSnippet).not.toContain('lenovo');
      expect(e.redactedSnippet).not.toContain('18.163.6.199');
      expect(e.redactedSnippet).not.toContain('26520');
      expect(e.redactedSnippet).not.toMatch(/ghp_[A-Za-z0-9]+/);
    }
  });

  it('s5 是真实会话轨迹，带里程碑与统计', () => {
    const s5 = traceEventsFor(5);
    // 第一条是整条会话的汇总（来自 session-79fcd236），后面是同一会话的 11 个里程碑
    const summary = s5.find((e) => e.id === 's5-molcosmos-push');
    expect(summary).toBeDefined();
    expect(summary.redactedSnippet).toContain('session-79fcd236');
    expect(summary.redactedSnippet).toContain('git push -u origin main');
    expect(summary.redactedSnippet).toContain('1167 次工具调用');
    // 脱敏后的片段里不能再出现本机盘符或用户名
    expect(summary.redactedSnippet).not.toMatch(/D:\\/);
    expect(summary.redactedSnippet).not.toContain('lenovo');
  });

  it('traceEventsFor 只返回该屏，且每屏非空', () => {
    for (const screen of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
      const got = traceEventsFor(screen);
      expect(got.length).toBeGreaterThan(0);
      expect(got.every((e) => e.screen === screen)).toBe(true);
    }
  });

  it('s2 与 s5 的节点图不是孤点', () => {
    expect(traceEventsFor(2).length).toBeGreaterThanOrEqual(4);
    expect(traceEventsFor(5).length).toBeGreaterThanOrEqual(8);
  });
});

/**
 * 产物扫描（SDS §6.1）。
 *
 * 只在 dist/ 存在时跑：`npm test` 在 build 之前也可能被调用，那时没有产物可扫，
 * 断言应该跳过而不是误报失败。CI 的顺序是 build → test，所以这道闸门实际会生效。
 */
describe('dist 产物扫描', () => {
  const dist = path.join(process.cwd(), 'dist');
  const hasDist = fs.existsSync(dist);

  /** 与 SDS §6.1 同一条模式，六类敏感串一起扫。 */
  const FORBIDDEN = /D:\\|lenovo|18\.163\.6\.199|26520|ghp_[A-Za-z0-9]+|Bearer /;

  function textFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...textFiles(full));
      // 字体是二进制，扫它没有意义
      else if (/\.(html|js|css|json|svg|txt|map)$/i.test(entry.name)) out.push(full);
    }
    return out;
  }

  it.runIf(hasDist)('dist/ 里没有任何敏感串', () => {
    const files = textFiles(dist);
    expect(files.length).toBeGreaterThan(0);

    const hits: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      const m = FORBIDDEN.exec(text);
      if (m) hits.push(`${path.relative(dist, file)}: ${m[0]}`);
    }
    expect(hits).toEqual([]);
  });
});
