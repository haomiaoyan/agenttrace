import { useEffect, useState } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function read(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(QUERY).matches;
}

/**
 * 订阅 `prefers-reduced-motion: reduce`，返回当前状态（SDS §4.4.2）。
 *
 * 用 addEventListener('change') 而不是 GSAP 的 matchMedia：
 * 这里要的是 React 状态，gsapSetup 那边要的是 timeline 的注册条件，
 * 两者分开，各自只做一件事。
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(read);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(QUERY);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);

    // 首帧之后系统设置可能已经变了，挂载时对齐一次
    setReduced(mql.matches);

    // Safari < 14 只有废弃的 addListener；两套都试，能挂上哪个算哪个
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);

  return reduced;
}
