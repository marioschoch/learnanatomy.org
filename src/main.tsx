import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { initI18n } from './i18n';
import { bootstrap } from './state';
import { initialBody } from './ui';
import { decodeGlb } from './viewer';

initI18n();
void bootstrap(decodeGlb, { body: initialBody() });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
