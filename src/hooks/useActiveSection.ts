import { useEffect, useState } from 'react';

type Span = { id: string; start: number; end: number };

/**
 * 滚动时判断当前停在哪一屏。
 * 用「与该屏重叠的高度」取最大，而不是「视口某个锚点落在谁身上」——
 * 有一屏可能比视口还矮，锚点法会让高亮提前跳到下一屏。
 *
 * 性能：offsetTop/offsetHeight 只缓存一次（初始 + resize + 文档高度变化），
 * 滚动过程中只做数值比较，不每帧触发八次 reflow。
 */
export function useActiveSection(ids: readonly string[]): string {
  const key = ids.join('|');
  const [active, setActive] = useState(() => ids[0] ?? '');

  useEffect(() => {
    const list = key.split('|').filter(Boolean);
    if (!list.length) return;

    let raf = 0;
    let spans: Span[] = [];

    const cache = () => {
      spans = [];
      for (const id of list) {
        const el = document.getElementById(id);
        if (!el) continue;
        const start = el.offsetTop;
        spans.push({ id, start, end: start + el.offsetHeight });
      }
    };

    const measure = () => {
      raf = 0;
      if (!spans.length) cache();

      const viewTop = window.scrollY;
      const viewBottom = viewTop + window.innerHeight;
      let best = list[0];
      let bestOverlap = -1;

      for (const s of spans) {
        const overlap = Math.min(viewBottom, s.end) - Math.max(viewTop, s.start);
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          best = s.id;
        }
      }

      setActive((prev) => (prev === best ? prev : best));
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

    // 字体加载 / 切换语言会让屏高变化，缓存要跟着失效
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
  }, [key]);

  return active;
}
