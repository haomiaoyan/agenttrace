/**
 * 脱敏纯函数（SDS §4.3 / D14）。
 *
 * 规则**顺序敏感**：先具体后通用。三条具体路径规则必须排在通用盘符路径之前，
 * 完整代理串必须排在裸端口之前；顺序错了不会抛错，只会安静地留下半截线索
 * （`127.0.0.1:26520` 退化成 `127.0.0.1:<proxy>`，端口替换了、主机还在）。
 *
 * 纯函数：不读全局状态、不改输入、不碰 DOM。签名固定 `(text: string) => string`。
 */

/** 本机工作区目录名。中文全角括号是真实字符，不要换成半角。 */
const WORKSPACE = 'ai项目（自用）';

/**
 * 盘符前缀的两种真实写法指向同一个位置：
 * - Windows 原生 `D:\dsh-home`
 * - MSYS / Git-Bash `/d/dsh-home`（本会话实际敲出来的形式，两种在日志里都有）
 *
 * 两个分支都要求前一个字符不是字母数字：
 * - 没有这条约束，`https://github.com/...` 里的 `s:/` 会被当成盘符路径，
 *   整条 URL 被替换成 `http~/path`——本项目的片段里全是 URL 和仓库地址，
 *   这不是理论风险。
 * - 同理，正文里的 `n/a/b` 不能被当成 `/a/` 盘符。
 */
const DRIVE = String.raw`(?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]|(?<![A-Za-z0-9])\/[a-z]\/)`;

/** 通用盘符路径的尾巴：吃到空白、引号、括号或语句标点为止。 */
const TAIL = '[^\\s"\'`;,)\\]]+';

/** 一条规则的单个匹配形态：正则 + 自己的替换文本。 */
type Variant = { readonly pattern: RegExp; readonly replacement: string };

/** 一条规则。`variants` 按数组顺序依次套用，同一规则内也是先具体后通用。 */
type Rule = {
  /** 仅用于单测点名与诊断，不参与匹配。 */
  readonly id: string;
  readonly variants: readonly Variant[];
};

/** 「盘符 + 目录名 + 尾部分隔符」与「盘符 + 目录名到此为止」两种形态。 */
function rootVariants(name: string, placeholder: string): Variant[] {
  return [
    // 有尾巴：把尾部分隔符一起吃进匹配，替换结果才能直接接上后面的路径段
    { pattern: new RegExp(`${DRIVE}${name}[\\\\/]`, 'gi'), replacement: `${placeholder}/` },
    { pattern: new RegExp(`${DRIVE}${name}`, 'gi'), replacement: placeholder },
  ];
}

/**
 * 九条规则，数组顺序即执行顺序。不要重排。
 */
const RULES: readonly Rule[] = [
  // 1 本机工作区 → ~/workspace
  { id: 'workspace', variants: rootVariants(WORKSPACE, '~/workspace') },
  // 2 DSH 用户目录 → ~/.dsh
  { id: 'dsh-home', variants: rootVariants('dsh-home', '~/.dsh') },
  // 3 DSH 安装目录 → ~/.dsh-install
  { id: 'dsh-install', variants: rootVariants('deepseek--harness', '~/.dsh-install') },
  // 4 其它任何盘符绝对路径 → ~/path（必须排在上面三条之后）
  {
    id: 'drive',
    variants: [{ pattern: new RegExp(`${DRIVE}${TAIL}`, 'gi'), replacement: '~/path' }],
  },
  // 5 用户名 → <user>（大小写不敏感）
  { id: 'user', variants: [{ pattern: /lenovo/gi, replacement: '<user>' }] },
  // 6 完整代理串 → <proxy>（必须排在规则 7 的裸端口之前）
  { id: 'proxy', variants: [{ pattern: /127\.0\.0\.1:26520/g, replacement: '<proxy>' }] },
  // 7 裸端口 → <proxy>
  { id: 'port', variants: [{ pattern: /\b26520\b/g, replacement: '<proxy>' }] },
  // 8 IP 字面量 → <ip>（字面量匹配，不用泛化 IPv4 正则，否则会误伤 127.0.0.1）
  { id: 'ip', variants: [{ pattern: /18\.163\.6\.199/g, replacement: '<ip>' }] },
  // 9 token / 凭据 → <redacted>（两种形态；本次会话未出现也实现）
  {
    id: 'token',
    variants: [
      { pattern: /ghp_[A-Za-z0-9]+/g, replacement: '<redacted>' },
      { pattern: /Bearer\s+[A-Za-z0-9._~+/=-]+/gi, replacement: '<redacted>' },
    ],
  },
];

/**
 * 把一段自由文本里的本机敏感信息替换为占位符。
 *
 * 保留：工具名、决策 ID（D1–D15）、时间顺序、hash 前 8 位——这些是页面的论据，
 * 抹掉就没有可核验性了。
 */
export function redact(text: string): string {
  let out = text;
  for (const rule of RULES) {
    for (const { pattern, replacement } of rule.variants) {
      // 每次新建 RegExp，不把 lastIndex 留在模块级对象上：
      // 函数因此没有可观察的副作用，同一输入永远同一输出。
      out = out.replace(new RegExp(pattern.source, pattern.flags), replacement);
    }
  }
  return out;
}

/** 规则 id 清单（9 条），供单测逐条点名，不参与运行时逻辑。 */
export const REDACTION_RULE_IDS: readonly string[] = RULES.map((r) => r.id);
