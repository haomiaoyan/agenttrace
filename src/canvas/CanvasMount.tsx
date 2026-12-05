import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { useReducedMotion } from '../lib/useReducedMotion';

export type CanvasMountProps = {
  /** canvas 元素的 id，与 Phase 1 契约一致（canvas-s2 等） */
  id: string;
  ariaLabel: string;
  /** 启动函数；返回清理函数 */
  start: (
    canvas: HTMLCanvasElement,
    opts: { reduced: boolean },
  ) => () => void;
  className?: string;
};

/**
 * 曾经启动过的 canvas id。canvas 的重挂由主题/语言驱动，那时元素多半在屏幕外；
 * 若还按「进入视口才启动」处理，切主题后画布会空白到用户再滚回来为止。
 * 记一份「已经开场过」，重挂时就直接画，不再等第二次进入。
 */
const startedOnce = new Set<string>();

/**
 * canvas 的挂载壳。
 *
 * 四件事：
 * 1. 用 ref 拿真实元素，调传入的 start()，卸载时调它返回的清理函数。
 * 2. **进视口才启动**（IntersectionObserver）。三个 canvas 模块的揭示动画只有
 *    0.9–1.2 s，而 s3/s5/s6/s7 在 900px 高的视口里都在折线以下——挂载即启动的话，
 *    用户滚到那一屏时动画早就跑完了，看到的是一张已经点亮的静态图。
 *    首次进入才 start，之后 disconnect；模块自身的揭示结束退订逻辑不变。
 * 3. 主题 / 语言 / reduced-motion 变化时重挂：canvas 上的颜色是从 CSS 变量读的、
 *    标签是 canvas 画的文字，这些都只在启动时读一次。重挂比重绘便宜，也不会漏。
 * 4. 不给 canvas 加 tabIndex——画布里的节点不是焦点目标，
 *    可访问等价物是旁边 DOM 里的文本（Phase 1 已经写好）。
 *
 * reduced-motion 下不等进入视口：那一路只有一次静态绘制、不订阅帧循环，
 * 提前画完既没有动画也没有开销，还能保证截图/打印时不是空白。
 */
export function CanvasMount({ id, ariaLabel, start, className }: CanvasMountProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();
  const { theme } = useTheme();
  const { lang } = useI18n();

  // start 的 identity 每次父渲染都会变；用 ref 转一手，避免它成为 effect 依赖
  // 而导致每次渲染都重挂整条动画。在 effect 里写，渲染期不产生副作用。
  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  }, [start]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    let cleanup: (() => void) | null = null;
    let io: IntersectionObserver | null = null;
    let cancelled = false;

    // 同步启动，不等下一帧：canvas 的 CSS 尺寸来自外层 figure 的 aspect-ratio /
    // min-height，挂载时已经确定，量出来不会是 0；字体即便还在加载，重挂
    // （theme/lang）或 resize 也会重绘，不会把字号错位留在最终画面上。
    const boot = () => {
      if (cancelled || !ref.current || cleanup) return;
      cleanup = startRef.current(ref.current, { reduced });
      startedOnce.add(id);
    };

    if (reduced || startedOnce.has(id)) {
      boot();
    } else if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io?.disconnect();
            io = null;
            boot();
          }
        },
        // bottom 取负值会把判定线从视口底边上移 15%：元素要真正走进画面
        // 一小段才触发（而不是刚露一个像素就开始），此时它已经明确被看到。
        { rootMargin: '0px 0px -15% 0px' },
      );
      io.observe(canvas);
    } else {
      // 没有 IntersectionObserver：退回立即启动，宁可动画早点跑完也不能空白
      boot();
    }

    return () => {
      cancelled = true;
      io?.disconnect();
      io = null;
      cleanup?.();
      cleanup = null;
    };
  }, [reduced, theme, lang, id]);

  return (
    <canvas
      ref={ref}
      id={id}
      className={className ?? 'stage__canvas'}
      role="img"
      aria-label={ariaLabel}
    />
  );
}

export default CanvasMount;
