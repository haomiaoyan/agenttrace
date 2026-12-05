import { useEffect, useRef } from 'react';
import './ScrollProgress.css';

export type ScrollProgressProps = { className?: string };

/**
 * 顶部 2px 进度条。值几乎每帧都在变，所以直写 transform、不走 React state，
 * 否则每帧都会重渲染整棵树。
 */
export function ScrollProgress({ className }: ScrollProgressProps) {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    let raf = 0;
    let max = 0;

    // scrollHeight 每帧读取会强制 reflow，缓存起来，只在尺寸变化时重算
    const cache = () => {
      max = document.documentElement.scrollHeight - window.innerHeight;
    };

    const measure = () => {
      raf = 0;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      bar.style.transform = `scaleX(${p})`;
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };

    const onResize = () => {
      cache();
      onScroll();
    };

    cache();
    measure();

    // 字体加载完成、切换语言后文档高度会变，比例要跟着重算
    const ro = new ResizeObserver(() => {
      cache();
      onScroll();
    });
    ro.observe(document.body);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className={`progress${className ? ' ' + className : ''}`} aria-hidden="true">
      <div ref={barRef} className="progress__bar" />
    </div>
  );
}

export default ScrollProgress;
