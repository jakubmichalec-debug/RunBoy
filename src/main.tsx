import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { keepStorage } from './app/persist';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

// Ask once per start to keep the plan and check-ins when the phone is low on space.
void keepStorage(navigator.storage);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
