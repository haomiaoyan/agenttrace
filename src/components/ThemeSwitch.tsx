import { useI18n } from '../i18n';
import './ThemeSwitch.css';

export type ThemeSwitchProps = { theme: 'dark' | 'light'; onToggle: () => void };

/**
 * 深浅主题开关。视觉参照 uiverse.io 的太阳/月亮滑块
 * （RiccardoRapelli / jolly-chicken-91），这里全部重写为类名 + 本地方案，
 * 不引入任何依赖：轨迹里只有 GSAP，没有动画库。
 *
 * 位移和月相都用 transform/opacity 过渡，不用 animation——
 * animation 会覆盖过渡，取消勾选时会直接跳回初始位。
 */
export function ThemeSwitch({ theme, onToggle }: ThemeSwitchProps) {
  const { t } = useI18n();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      className="theme-switch"
      role="switch"
      aria-checked={isDark}
      /* 名字是设置项（「深色主题」），状态由 aria-checked 表达；
         动作说明放 title，不塞进名字以免读屏念出矛盾句。 */
      aria-label={t('nav.theme.setting')}
      title={t(isDark ? 'nav.theme.dark' : 'nav.theme.light')}
      onClick={onToggle}
      data-state={theme}
    >
      <span className="theme-switch__track" aria-hidden="true">
        <span className="theme-switch__orb">
          <svg className="theme-switch__sun" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="4.2" fill="currentColor" />
            <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6" />
            </g>
          </svg>
          <svg className="theme-switch__moon" viewBox="0 0 24 24">
            <path
              d="M20.2 14.6A8.4 8.4 0 1 1 9.4 3.8a6.6 6.6 0 0 0 10.8 10.8Z"
              fill="currentColor"
            />
          </svg>
        </span>
        <span className="theme-switch__stars">
          <i />
          <i />
          <i />
        </span>
      </span>
    </button>
  );
}

export default ThemeSwitch;
