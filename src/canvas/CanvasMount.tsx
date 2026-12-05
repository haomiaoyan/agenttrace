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
 * canvas 的挂载壳。
 *
 * 三件事：
 * 1. 用 ref 拿真实元素，调传入的 start()，卸载时调它返回的清理函数。
 * 2. 主题 / 语言 / reduced-motion 变化时重挂：canvas 上的颜色是从 CSS 变量读的、
 *    标签是 canvas 画的文字，这些都只在启动时读一次。重挂比重绘便宜，也不会漏。
 * 3. 不给 canvas 加 tabIndex——画布里的节点不是焦点目标，
 *    可访问等价物是旁边 DOM 里的文本（Phase 1 已经写好）。
 *
 * 注意 start 一定要用 ref 记住最新一份，否则父组件每次渲染都会重挂载整条动画。
 */
export function CanvasMount({ id, ariaLabel, start, className }: CanvasMountProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const reduced = useReducedMotion();
  const { theme } = useTheme();
  const { lang } = useI18n();

  // start 的 identity 每次父渲染都会变；用 ref 转一手，挂载只看下面四个依赖
  const startRef = useRef(start);
  startRef.current = start;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    // 等一帧：字体可能还在加载，量出来的尺寸会是 0
    let cleanup: (() => void) | null = null;
    let cancelled = false;

    const boot = () => {
      if (cancelled || !ref.current) return;
      cleanup = startRef.current(ref.current, { reduced });
    };

    boot();

    return () => {
      cancelled = true;
      cleanup?.();
      cleanup = null;
    };
  }, [reduced, theme, lang]);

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
