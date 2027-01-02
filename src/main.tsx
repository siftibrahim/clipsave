import './polyfills';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker safely (older Smart TV WebViews may fail or lack full SW support)
try {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    registerSW({ immediate: true });
  }
} catch {
  // Ignore SW registration failure on unsupported browsers
}

createRoot(document.getElementById('root')!).render(<App />);
