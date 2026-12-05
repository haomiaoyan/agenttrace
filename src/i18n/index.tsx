import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * 双语字典。缺 key 时 `t()` 返回 key 本身（见下方 t 实现），
 * 这样漏翻的地方会直接以 key 的形式露在页面上，便于发现。
 */
export const dict: { zh: Record<string, string>; en: Record<string, string> } = {
  zh: {
    'brand.mark': 'AGENTTRACE',
    'brand.sub': '一次 Agent 任务的完整轨迹',
    'a11y.skip': '跳到正文',
    'nav.label': '章节导航',
    'nav.theme.dark': '切换到浅色主题',
    'nav.theme.light': '切换到深色主题',
    /* 开关的无障碍名必须是「设置项」而不是「动作」：
       role="switch" + aria-checked 已经把开/关念出来了，
       若名字再写「切换到浅色主题」，读屏会念成
       「切换到浅色主题，开关，开」——自相矛盾。
       动作提示留给按钮的 title 属性。 */
    'nav.theme.setting': '深色主题',
    'nav.lang.label': '界面语言',
    'nav.lang.zh': '中文',
    'nav.lang.en': 'EN',
    'nav.top': '回到顶部',

    'nav.s1': '开场',
    'nav.s2': 'skill 发现',
    'nav.s3': '工作区扫描',
    'nav.s4': '计划',
    'nav.s5': '工具调用',
    'nav.s6': '审查',
    'nav.s7': '交付',
    'nav.s8': '尾声',

    's1.kicker': '01 · 开场',
    /* 标题按语义分成两行：让浏览器自动断行会断在「从」后面 */
    's1.title1': '一次任务，',
    's1.title2': '从需求到交付',
    's1.lede':
      '这不是一份写好的说明书。下面八屏全部取自一次真实会话：一句话需求进去，一个可部署的站点出来，中间的每一次 grep、每一次 rm、每一次被审查打回，都留在日志里。',
    's1.lede2':
      '轨迹不按「先写什么后写什么」排列，而按一次 Agent 循环实际发生的顺序排列。',
    's1.fact1': '阶段',
    's1.fact2': '决策项',
    's1.fact3': '仓库勘察',
    's1.fact4': '来源',
    's1.fact4v': '单次会话',

    's2.kicker': '02 · skill 发现',
    's2.title': '先找工具，再动手',
    's2.lede':
      'Agent 动手前先问一件事：这台机器上已经有什么能力？本地 skill 目录、全局技能库被逐个枚举，命中的名字才进入下一步。',
    's2.lede2': '示例链路：一个口语化的「拷问我」被解析成 grilling 技能，而不是被当成普通提问。',
    's2.canvas': 'skill 调用链图谱',

    's3.kicker': '03 · 工作区扫描',
    's3.title': '先摸清地面',
    's3.lede':
      '在没有完整上下文的情况下改代码，风险来自「以为这里没有别的东西」。所以先扫目录、再读提交数，把 16 个仓库的活跃度铺开。',
    's3.lede2': '仓库图谱里每个点是一次真实勘察结果：最近一次提交时间与提交总数。',
    's3.canvas': '仓库活跃度图谱',

    's4.kicker': '04 · 计划',
    's4.title': '把含糊的地方钉死',
    's4.lede':
      '需求里真正含糊的地方不会自己消失。十五项决策逐条问出来、记下来：题材、主题数量、动画边界、验收标准、脱敏范围。',
    's4.lede2': '决策表是后面所有代码的依据，也是这一页能公开的原因——没有一项是靠猜的。',
    's4.canvas': '决策项清单',

    's5.kicker': '05 · 工具调用',
    's5.title': '每一步都留证',
    's5.lede':
      '删除两个符号链接、复核一次 SHA-256，这类动作在日志里只有一行。但正是这些行，让「我确实做过」从声明变成可核验的记录。',
    's5.lede2': '每段记录都可以展开原文，路径与用户名已在采集时替换为占位符。',
    's5.canvas': '工具调用时间线',
    's5.snippetLabel': '查看原始记录（已脱敏）',

    's6.kicker': '06 · 审查',
    's6.title': '交付前先被拦一次',
    's6.lede':
      '闸门检查会在交付之前运行，逐项枚举「这句话是不是把责任推回给了用户」。不过闸就停下，不往下走。',
    's6.lede2': '独立审查是另一道：不看实现过程，只看产物是否符合事前写下的规格。',
    's6.canvas': '闸门项逐条状态',

    's7.kicker': '07 · 交付',
    's7.title': '八阶段的流水线',
    's7.lede':
      '需求澄清 → 计划 → 独立审查 → 验证并修订 → 设计说明书 → 第二轮审查与实测校正 → 交接 → 实现。任何一个阶段被打回，都回到上一个阶段重新走。',
    's7.lede2': '这条流水线的形状，就是这一页的骨架。',
    's7.canvas': '阶段流程图',

    's8.kicker': '08 · 尾声',
    's8.title': '技术深度不在形容词里',
    's8.lede':
      '同一套流程换个题材照样跑得通。可迁移的不是这八屏的排版，是上面那些决策、日志与闸门。',
    's8.lede2': '页面本身也接受检验：深浅双主题、中英双语、键盘可达、降动效下静止。',
    's8.back': '回到开场',
    'common.themeNote': '深浅主题切换',
    'common.langNote': '中英切换',
    'common.contents': '本页八屏',

    /* D1–D15：第 4 屏的决策表原文，来自访谈记录，不是补充说明 */
    'd1': '独立新作品，不是作品集聚合站',
    'd2': '技术深度为主，视觉表现为支撑',
    'd3': 'React 18 + Vite 6 + TS + GSAP + canvas 手绘',
    'd4': 'GitHub Pages 公开部署',
    'd5': '题材：一次 AI Agent 任务的执行链',
    'd6': '中英双语',
    'd7': '复用既有视觉基础，另做题材视觉',
    'd8': '滚动叙事主线 + 关键节点交互展开',
    'd9': '数据取自本次会话真实轨迹',
    'd10': 'Uiverse / React Bits 组件起步 + 本地化',
    'd11': '深浅双主题，默认深色',
    'd12': '脚本可验证验收：无溢出、对比度、降动效、60fps',
    'd13': '仓库名 agenttrace',
    'd14': '日志统一脱敏：路径与用户名占位',
    'd15': '每个日志节点带「查看原始记录」入口',

    /* 第 6 屏闸门类别，取自 delivery-no-pseudoblock 的检查项命名 */
    'gate1': '责任转嫁：把决定权推回用户',
    'gate2': '半途交付：声明代替完成',
    'gate3': '最优步隐藏：没说自己跳过了什么',
    'gate4': '伪阻断提问：拿问题当中止符',
    'gate5': '委婉拖延：用「稍后」占位',
    'gate.state': '已枚举',

    /* 第 7 屏八阶段，取自 plan-sds-review 的流程定义 */
    'stage.1': '需求澄清',
    'stage.2': '计划',
    'stage.3': '独立审查 #1',
    'stage.4': '验证并修订',
    'stage.5': '设计说明书',
    'stage.6': '审查 #2 + 实测校正',
    'stage.7': '交接',
    'stage.8': '实现',

    's5.logLabel': 'sha256sum 复核',
    's5.snippet': `$ rm .agents/skills/grill-me .agents/skills/grill
$ sha256sum src/assets/fonts/inter-tight-latin.woff2
44872  ~/workspace/agenttrace/src/assets/fonts/inter-tight-latin.woff2
# 路径已替换为 ~/workspace，用户名替换为 <user>，未保留原始串`,
    's1.fact1v': '08',
    's1.fact2v': '15',
    's1.fact3v': '16',
  },
  en: {
    'brand.mark': 'AGENTTRACE',
    'brand.sub': 'The full trace of one agent task',
    'a11y.skip': 'Skip to content',
    'nav.label': 'Section navigation',
    'nav.theme.dark': 'Switch to light theme',
    'nav.theme.light': 'Switch to dark theme',
    'nav.theme.setting': 'Dark theme',
    'nav.lang.label': 'Interface language',
    'nav.lang.zh': '中文',
    'nav.lang.en': 'EN',
    'nav.top': 'Back to top',

    'nav.s1': 'Opening',
    'nav.s2': 'Skill discovery',
    'nav.s3': 'Workspace scan',
    'nav.s4': 'Plan',
    'nav.s5': 'Tool calls',
    'nav.s6': 'Review',
    'nav.s7': 'Delivery',
    'nav.s8': 'Coda',

    's1.kicker': '01 · Opening',
    's1.title1': 'One task,',
    's1.title2': 'from request to delivery',
    's1.lede':
      'This is not a written-up walkthrough. All eight screens come from a single real session: one sentence in, one deployable site out, and every grep, every rm, every pushback from review left in the log.',
    's1.lede2':
      'The trace follows the order an agent loop actually happens in, not the order the prose would like it in.',
    's1.fact1': 'Stages',
    's1.fact2': 'Decisions',
    's1.fact3': 'Repos surveyed',
    's1.fact4': 'Source',
    's1.fact4v': 'one session',

    's2.kicker': '02 · Skill discovery',
    's2.title': 'Find the tool before the work',
    's2.lede':
      'Before touching anything, the agent asks one question: what can this machine already do? Local skill directories and the global catalog get enumerated; only the names that match move forward.',
    's2.lede2':
      'Example chain: a plain-language request to be grilled resolves to a grilling skill instead of being treated as ordinary chat.',
    's2.canvas': 'Skill invocation graph',

    's3.kicker': '03 · Workspace scan',
    's3.title': 'Learn the ground first',
    's3.lede':
      'Editing code without full context is risky because of what you assume is not there. So the tree is scanned first, then commit counts, spreading 16 repositories of activity onto one plane.',
    's3.lede2':
      'Each point in the repo graph is a real survey result: last commit date and total commit count.',
    's3.canvas': 'Repository activity graph',

    's4.kicker': '04 · Plan',
    's4.title': 'Pin down what is vague',
    's4.lede':
      'The vague parts of a request do not dissolve on their own. Fifteen decisions were asked for one by one and written down: subject, number of themes, animation boundary, acceptance criteria, redaction scope.',
    's4.lede2':
      'That decision table is what every later line of code answers to — and why this page can be public. None of it was guessed.',
    's4.canvas': 'Decision list',

    's5.kicker': '05 · Tool calls',
    's5.title': 'Every step leaves a trace',
    's5.lede':
      'Deleting two symlinks, re-checking one SHA-256 — actions like these are a single line in a log. Those lines are what turns "I did it" from a claim into a verifiable record.',
    's5.lede2':
      'Each record expands to its source text; paths and usernames were replaced with placeholders at collection time.',
    's5.canvas': 'Tool call timeline',
    's5.snippetLabel': 'View raw record (redacted)',

    's6.kicker': '06 · Review',
    's6.title': 'Blocked once before shipping',
    's6.lede':
      'A delivery gate runs before hand-off, enumerating item by item whether a sentence pushes the work back onto the user. If the gate fails, the run stops there.',
    's6.lede2':
      'Independent review is the other half: it ignores how the work was done and checks the artifact against the spec written beforehand.',
    's6.canvas': 'Gate item status',

    's7.kicker': '07 · Delivery',
    's7.title': 'An eight-stage pipeline',
    's7.lede':
      'Clarify → plan → independent review → verify and revise → design spec → second review with measured corrections → hand-off → implement. Any stage can send the run back to the previous one.',
    's7.lede2': 'The shape of that pipeline is the skeleton of this page.',
    's7.canvas': 'Stage flow diagram',

    's8.kicker': '08 · Coda',
    's8.title': 'Depth is not an adjective',
    's8.lede':
      'Point this same pipeline at another subject and it still runs. What transfers is not the layout of these eight screens but the decisions, logs and gates above.',
    's8.lede2':
      'The page itself takes the same test: two themes, two languages, keyboard reachable, motionless under reduced motion.',
    's8.back': 'Back to the opening',
    'common.themeNote': 'Light and dark themes',
    'common.langNote': 'Chinese and English',
    'common.contents': 'Eight screens',

    'd1': 'A standalone piece, not a portfolio aggregator',
    'd2': 'Technical depth first, visual treatment in support',
    'd3': 'React 18 + Vite 6 + TS + GSAP + hand-drawn canvas',
    'd4': 'Public deploy on GitHub Pages',
    'd5': 'Subject: the execution chain of one AI agent task',
    'd6': 'Bilingual, Chinese and English',
    'd7': 'Reuse the existing visual base, new subject-specific visuals',
    'd8': 'Scrollytelling spine with interactive nodes',
    'd9': 'Data comes from this session’s real trace',
    'd10': 'Start from Uiverse / React Bits, localise to TS',
    'd11': 'Two themes, dark by default',
    'd12': 'Script-verifiable acceptance: overflow, contrast, reduced motion, 60fps',
    'd13': 'Repository name agenttrace',
    'd14': 'Uniform redaction: paths and usernames replaced',
    'd15': 'Every log node carries a raw-record entry point',

    'gate1': 'Responsibility transfer: handing the call back to the user',
    'gate2': 'Half delivery: declaration standing in for completion',
    'gate3': 'Hidden best step: not saying what was skipped',
    'gate4': 'Pseudo-blocking question: a question used as a full stop',
    'gate5': 'Soft delay: "later" used as a placeholder',
    'gate.state': 'enumerated',

    'stage.1': 'Clarify',
    'stage.2': 'Plan',
    'stage.3': 'Review #1',
    'stage.4': 'Verify & revise',
    'stage.5': 'Design spec',
    'stage.6': 'Review #2 + measured fixes',
    'stage.7': 'Hand-off',
    'stage.8': 'Implement',

    's5.logLabel': 'sha256sum check',
    's5.snippet': `$ rm .agents/skills/grill-me .agents/skills/grill
$ sha256sum src/assets/fonts/inter-tight-latin.woff2
44872  ~/workspace/agenttrace/src/assets/fonts/inter-tight-latin.woff2
# paths replaced with ~/workspace, username with <user>; originals not kept`,
    's1.fact1v': '08',
    's1.fact2v': '15',
    's1.fact3v': '16',
  },
};

export type Lang = keyof typeof dict;
const STORAGE_KEY = 'agenttrace:lang';

type Ctx = {
  lang: Lang;
  t: (key: string) => string;
  setLang: (l: Lang) => void;
};

const LanguageContext = createContext<Ctx | null>(null);

function read(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'zh' || v === 'en') return v;
  } catch {
    /* 忽略 */
  }
  return 'zh';
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(read);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* 忽略 */
    }
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);

  const value = useMemo<Ctx>(() => {
    const table: Record<string, string> = dict[lang];
    return {
      lang,
      setLang,
      // 缺 key 返回 key 本身，漏翻会直接显示在页面上而不是变成空白。
      t: (k: string) => table[k] ?? k,
    };
  }, [lang, setLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n(): Ctx {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useI18n must be used inside LanguageProvider');
  return ctx;
}
