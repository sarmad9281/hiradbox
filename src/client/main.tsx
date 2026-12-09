import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import AppReadySignal from './components/AppReadySignal';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('ریشه برنامه یافت نشد.');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <AppReadySignal />
      <App />
    </BrowserRouter>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // ثبت Service Worker اختیاری است؛ نبود آن تجربه آفلاین را محدود می‌کند
    });
  });
}
