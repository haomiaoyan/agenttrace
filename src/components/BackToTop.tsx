import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import './BackToTop.css';

export type BackToTopProps = { className?: string };

export function BackToTop({ className }: BackToTopProps) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      setShown(window.scrollY > window.innerHeight * 0.8);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <div className={`totop${shown ? ' is-shown' : ''}${className ? ' ' + className : ''}`}>
      <button
        type="button"
        className="totop__btn"
        aria-label={t('nav.top')}
        onClick={() =>
          window.scrollTo({
            top: 0,
            // 降动效下平滑滚过整页是折磨，base.css 只能关 CSS 的 scroll-behavior
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
              ? 'auto'
              : 'smooth',
          })
        }
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M12 19V5M6 11l6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}

export default BackToTop;
