import { useI18n } from '../i18n';
import './LangSwitch.css';

export type LangSwitchProps = { lang: 'zh' | 'en'; onChange: (l: 'zh' | 'en') => void };

/**
 * 中英切换。nephron 用的是 React Bits 的 RubberSegment（带 motion 依赖）；
 * 本项目依赖清单只有 react/react-dom/gsap，所以这里用纯 CSS 复刻同一个
 * 「滑块跟着选中项跑」的动效：滑块是一个绝对定位元素，靠 transform 过渡。
 */
export function LangSwitch({ lang, onChange }: LangSwitchProps) {
  const { t } = useI18n();
  const options = [
    { value: 'zh' as const, label: t('nav.lang.zh') },
    { value: 'en' as const, label: t('nav.lang.en') },
  ];
  const index = options.findIndex((o) => o.value === lang);

  return (
    <div className="lang-switch" role="group" aria-label={t('nav.lang.label')}>
      <span
        className="lang-switch__thumb"
        aria-hidden="true"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="lang-switch__opt"
          aria-pressed={lang === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default LangSwitch;
