import { useEffect, useRef } from 'react';
import TopBar from './components/TopBar';
import ScrollProgress from './components/ScrollProgress';
import BackToTop from './components/BackToTop';
import RawSnippetButton from './components/RawSnippetButton';
import { dict, useI18n } from './i18n';
import { useTheme } from './theme';
import { useActiveSection } from './hooks/useActiveSection';
import { CanvasMount } from './canvas/CanvasMount';
import { startTraceGraph } from './canvas/TraceGraph';
import { startRepoGraph } from './canvas/RepoGraph';
import { startStageFlow } from './canvas/StageFlow';
import { setupScrollAnimations } from './lib/gsapSetup';
import { traceEventsFor } from './data/trace.generated';
import { repos } from './data/repos.generated';
import './App.css';

/**
 * 八屏 id 是 Phase 2 的契约：section#s1..s8 与 canvas#canvas-s2/s3/s5/s6/s7
 * 必须在后续阶段保持不变，动效层按这些 id 挂载。
 */
const SECTION_IDS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'] as const;

const DECISION_IDS = [
  'd1', 'd2', 'd3', 'd4', 'd5',
  'd6', 'd7', 'd8', 'd9', 'd10',
  'd11', 'd12', 'd13', 'd14', 'd15',
] as const;

const GATE_IDS = ['gate1', 'gate2', 'gate3', 'gate4', 'gate5'] as const;

const STAGE_IDS = [
  'stage.1', 'stage.2', 'stage.3', 'stage.4',
  'stage.5', 'stage.6', 'stage.7', 'stage.8',
] as const;

export default function App() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const activeId = useActiveSection(SECTION_IDS);

  const mainRef = useRef<HTMLElement | null>(null);

  const sections = SECTION_IDS.map((id) => ({
    id,
    label: t(`nav.${id}`),
  }));

  // 八阶段标签：canvas 里要按当前语言画文字，所以从同一份字典取，
  // 不在 canvas 模块里再抄一遍翻译
  const stageNodes = STAGE_IDS.map((id) => ({
    id,
    label: { zh: dict.zh[id] ?? id, en: dict.en[id] ?? id },
  }));

  // 三个 canvas 各拿自己那屏的事件。这里在渲染期算一次就够：
  // 数据是模块级常量，语言切换不影响它（标签由 canvas 按 lang 自己取）。
  const s2Events = traceEventsFor(2);
  const s5Events = traceEventsFor(5);
  const s6Events = traceEventsFor(6);

  // 动效只有一处注册点。依赖 lang：切换语言后 DOM 高度会变，
  // ScrollTrigger 的起止位置必须重算，重建 context 比 refresh 更干净。
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    return setupScrollAnimations(root);
  }, [lang]);

  return (
    <>
      {/* 键盘用户进正文前要先跳过顶栏的导航与两个开关 */}
      <a className="skip-link" href="#s1">
        {t('a11y.skip')}
      </a>

      <ScrollProgress />
      <TopBar sections={sections} activeId={activeId} />

      <main id="main" ref={mainRef}>
        {/* ── 1 开场 ── */}
        {/* tabIndex=-1：skip-link 只滚动不够，焦点必须真的移进来 */}
        <section id="s1" className="section hero" aria-labelledby="s1-title" tabIndex={-1}>
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker" data-anim="hero">
                {t('s1.kicker')}
              </p>
              <h1 id="s1-title" className="hero__title" data-anim="hero">
                <span className="hero__title-line">{t('s1.title1')}</span>
                <span className="hero__title-line">{t('s1.title2')}</span>
              </h1>
              <p className="hero__lede" data-anim="hero">
                {t('s1.lede')}
              </p>
              <p className="hero__lede2" data-anim="hero">
                {t('s1.lede2')}
              </p>

              {/* 前三个是计数：GSAP 从 00 数到 `data-to` 的值
                  （08 / 15 / 16，见 i18n 的 s1.factNv）。第四个不是数字，不参与。
                  目标值走属性而不是从文本里读：这样切语言时 React 每次渲染都
                  重新给出新目标，GSAP 不依赖「读到的当前文本是不是旧的」。 */}
              <div className="facts" data-anim="hero">
                <div className="facts__item">
                  <span className="facts__v" data-count data-to={t('s1.fact1v')}>
                    {t('s1.fact1v')}
                  </span>
                  <span className="facts__k">{t('s1.fact1')}</span>
                </div>
                <div className="facts__item">
                  <span className="facts__v" data-count data-to={t('s1.fact2v')}>
                    {t('s1.fact2v')}
                  </span>
                  <span className="facts__k">{t('s1.fact2')}</span>
                </div>
                <div className="facts__item">
                  <span className="facts__v" data-count data-to={t('s1.fact3v')}>
                    {t('s1.fact3v')}
                  </span>
                  <span className="facts__k">{t('s1.fact3')}</span>
                </div>
                <div className="facts__item">
                  <span className="facts__v">{t('s1.fact4v')}</span>
                  <span className="facts__k">{t('s1.fact4')}</span>
                </div>
              </div>
            </div>

            {/* 右栏：本页八屏的目录。开场不给空白，直接摊开全篇要讲什么 */}
            <nav className="hero__index" aria-label={t('common.contents')} data-anim="hero">
              <p className="index__head">{t('common.contents')}</p>
              <ol className="index">
                {sections.map((s, i) => (
                  <li key={s.id}>
                    <a className="index__row" href={`#${s.id}`}>
                      <span className="index__num">{String(i + 1).padStart(2, '0')}</span>
                      <span className="index__label">{s.label}</span>
                      <span className="index__rule" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </div>
        </section>

        {/* ── 2 skill 发现 ── */}
        <section id="s2" className="section" data-split aria-labelledby="s2-title">
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker">{t('s2.kicker')}</p>
              <h2 id="s2-title" className="section__title">
                {t('s2.title')}
              </h2>
              <p className="section__lede">{t('s2.lede')}</p>
              <p className="section__lede2">{t('s2.lede2')}</p>
            </div>
            <div className="section__stage">
              <figure className="stage stage--tall" data-figure="trace-graph" data-reveal>
                <CanvasMount
                  id="canvas-s2"
                  ariaLabel={t('s2.canvas')}
                  start={(canvas, o) => startTraceGraph(canvas, s2Events, o)}
                />
                <figcaption className="stage__caption">{t('s2.canvas')}</figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* ── 3 工作区扫描 ── */}
        <section id="s3" className="section" data-split aria-labelledby="s3-title">
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker">{t('s3.kicker')}</p>
              <h2 id="s3-title" className="section__title">
                {t('s3.title')}
              </h2>
              <p className="section__lede">{t('s3.lede')}</p>
              <p className="section__lede2">{t('s3.lede2')}</p>
            </div>
            <div className="section__stage">
              <figure className="stage stage--wide" data-figure="repo-graph" data-reveal>
                <CanvasMount
                  id="canvas-s3"
                  ariaLabel={t('s3.canvas')}
                  start={(canvas, o) => startRepoGraph(canvas, repos, o)}
                />
                <figcaption className="stage__caption">{t('s3.canvas')}</figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* ── 4 计划 ── */}
        <section id="s4" className="section" data-split aria-labelledby="s4-title">
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker">{t('s4.kicker')}</p>
              <h2 id="s4-title" className="section__title">
                {t('s4.title')}
              </h2>
              <p className="section__lede">{t('s4.lede')}</p>
              <p className="section__lede2">{t('s4.lede2')}</p>
            </div>
            <div className="section__stage">
              <dl className="decisions" data-reveal>
                {DECISION_IDS.map((id) => (
                  <div key={id} className="decision">
                    <dt className="decision__id">{id.toUpperCase()}</dt>
                    <dd className="decision__v">{t(id)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* ── 5 工具调用 ── */}
        <section id="s5" className="section" data-split aria-labelledby="s5-title">
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker">{t('s5.kicker')}</p>
              <h2 id="s5-title" className="section__title">
                {t('s5.title')}
              </h2>
              <p className="section__lede">{t('s5.lede')}</p>
              <p className="section__lede2">{t('s5.lede2')}</p>
            </div>
            <div className="section__stage">
              <div className="logline">
                <div className="logline__row">
                  <span className="logline__t">T+00:12</span>
                  {/* 这两条是 s5 事件的摘要行，数字与下方展开的 redactedSnippet 同源 */}
                  <span className="logline__cmd">
                    rm .claude/skills/<em>grill-me</em> .claude/skills/<em>grilling</em>
                  </span>
                </div>
                <div className="logline__row">
                  <span className="logline__t">T+00:13</span>
                  <span className="logline__cmd">
                    {t('s5.logLabel')} → 19e66020 / ec91c3f6
                  </span>
                </div>
                {/* D15：入口展开的是 s5 事件的 redactedSnippet，标签明写「已脱敏」 */}
                <RawSnippetButton
                  snippet={s5Events[0]?.redactedSnippet ?? ''}
                  label={t('s5.snippetLabel')}
                />
              </div>
              <figure
                className="stage stage--wide"
                data-figure="trace-graph"
                data-reveal
                style={{ marginTop: 16 }}
              >
                <CanvasMount
                  id="canvas-s5"
                  ariaLabel={t('s5.canvas')}
                  start={(canvas, o) => startTraceGraph(canvas, s5Events, o)}
                />
                <figcaption className="stage__caption">{t('s5.canvas')}</figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* ── 6 审查 ── */}
        <section id="s6" className="section" data-split aria-labelledby="s6-title">
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker">{t('s6.kicker')}</p>
              <h2 id="s6-title" className="section__title">
                {t('s6.title')}
              </h2>
              <p className="section__lede">{t('s6.lede')}</p>
              <p className="section__lede2">{t('s6.lede2')}</p>
            </div>
            <div className="section__stage">
              <ul className="gate" data-reveal>
                {GATE_IDS.map((id, i) => (
                  <li key={id} className="gate__row">
                    <span className="gate__id">G{String(i + 1).padStart(2, '0')}</span>
                    <span>{t(id)}</span>
                    <span className="gate__state">{t('gate.state')}</span>
                  </li>
                ))}
              </ul>
              <figure
                className="stage stage--wide"
                data-figure="trace-graph"
                data-reveal
                style={{ marginTop: 16 }}
              >
                <CanvasMount
                  id="canvas-s6"
                  ariaLabel={t('s6.canvas')}
                  start={(canvas, o) => startTraceGraph(canvas, s6Events, o)}
                />
                <figcaption className="stage__caption">{t('s6.canvas')}</figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* ── 7 交付：八阶段流程图 ── */}
        <section id="s7" className="section" data-split aria-labelledby="s7-title">
          <div className="section__inner">
            <div className="section__head">
              <p className="section__kicker">{t('s7.kicker')}</p>
              <h2 id="s7-title" className="section__title">
                {t('s7.title')}
              </h2>
              <p className="section__lede">{t('s7.lede')}</p>
              <p className="section__lede2">{t('s7.lede2')}</p>
            </div>
            <div className="section__stage">
              <figure className="stage stage--wide" data-figure="stage-flow" data-reveal>
                <CanvasMount
                  id="canvas-s7"
                  ariaLabel={t('s7.canvas')}
                  start={(canvas, o) => startStageFlow(canvas, stageNodes, o)}
                />
                <figcaption className="stage__caption">{t('s7.canvas')}</figcaption>
              </figure>
              {/* 八阶段的文字版：canvas 未挂载时流程仍可读，
                  挂载后这里同时是 canvas 的无障碍等价文本 */}
              <ol className="flow" data-reveal>
                {STAGE_IDS.map((id, i) => (
                  <li key={id} className="flow__step">
                    <span className="flow__num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="flow__label">{t(id)}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* ── 8 尾声 ── */}
        <section id="s8" className="section" aria-labelledby="s8-title">
          <div className="section__inner">
            <div className="coda">
              <div className="section__head">
                <p className="section__kicker">{t('s8.kicker')}</p>
                <h2 id="s8-title" className="section__title">
                  {t('s8.title')}
                </h2>
                <p className="section__lede">{t('s8.lede')}</p>
                <p className="section__lede2">{t('s8.lede2')}</p>
              </div>

              {/* 第 8 屏的交互占位：本页两个可验的开关，直接给出当前状态，
                  Phase 2 不需要再往这里挂 canvas */}
              <dl className="coda__switches" data-reveal>
                <div className="coda__switch">
                  <dt>{t('common.themeNote')}</dt>
                  <dd data-live="theme">{theme}</dd>
                </div>
                <div className="coda__switch">
                  <dt>{t('common.langNote')}</dt>
                  <dd data-live="lang">{lang}</dd>
                </div>
              </dl>

              <div className="coda__foot">
                <a className="coda__back" href="#s1">
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <path d="M12 19V5M6 11l6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {t('s8.back')}
                </a>
                <span className="coda__meta">AGENTTRACE · 2026</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <BackToTop />
    </>
  );
}
