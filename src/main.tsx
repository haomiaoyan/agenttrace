import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { LanguageProvider } from './i18n';
import { ThemeProvider } from './theme';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

// 顺序与 nephron/src/main.tsx:5-7 一致：fonts → tokens → base。
// ThemeProvider 在外、LanguageProvider 在内：主题只影响 DOM 属性，
// 语言会影响 documentElement.lang，两者互不依赖。
createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </ThemeProvider>
  </StrictMode>,
);
