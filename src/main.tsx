import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';

// Phase 1 will replace this placeholder with the real <App /> composition.
function PlaceholderApp() {
  return <div className="app-placeholder">AgentTrace</div>;
}

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

createRoot(container).render(
  <StrictMode>
    <PlaceholderApp />
  </StrictMode>,
);
