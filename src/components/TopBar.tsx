import ThemeSwitch from './ThemeSwitch';
import LangSwitch from './LangSwitch';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { useScrolled } from '../hooks/useScrolled';
import './TopBar.css';

export type TopBarProps = {
  sections: { id: string; label: string }[];
  activeId: string;
};

/**
 * 固定顶栏：品牌 + 章节导航 + 主题/语言控件。
 * sections 由 App 传入（id 必须是 section 的真实 id，用于锚点跳转），
 * activeId 用于高亮当前屏；两者都不在组件内部硬编码，避免和 App 的八屏脱钩。
 *
 * 主题与语言直接取 context，而不是再开一层 props：这两个状态本来就是全局的，
 * 顶栏只是它们的第二个消费者。ThemeSwitch / LangSwitch 本身仍是纯受控组件。
 */
export function TopBar({ sections, activeId }: TopBarProps) {
  const { t, lang, setLang } = useI18n();
  const { theme, toggle } = useTheme();
  const scrolled = useScrolled(12);

  return (
    <header className="topbar" data-scrolled={scrolled ? '' : undefined}>
      <a className="topbar__brand" href="#s1">
        <span className="topbar__mark">{t('brand.mark')}</span>
        <span className="topbar__sub">{t('brand.sub')}</span>
      </a>

      <nav className="topbar__nav" aria-label={t('nav.label')}>
        <ul className="topbar__list">
          {sections.map((s, i) => {
            const active = s.id === activeId;
            return (
              <li key={s.id}>
                <a
                  className="topbar__link"
                  href={`#${s.id}`}
                  data-active={active ? '' : undefined}
                  aria-current={active ? 'true' : undefined}
                >
                  <span className="topbar__num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="topbar__link-label">{s.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="topbar__actions">
        <LangSwitch lang={lang} onChange={setLang} />
        <ThemeSwitch theme={theme} onToggle={toggle} />
      </div>
    </header>
  );
}

export default TopBar;
