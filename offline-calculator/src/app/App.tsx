import { useCallback, useEffect, useState } from 'react';
import type { OfflineSettings } from './lib/types';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './lib/storage';
import { CalculatorPage } from './pages/CalculatorPage';
import { AdminPage } from './pages/AdminPage';

type View = 'calculator' | 'admin';

/**
 * ریشه برنامه آفلاین.
 *
 * - دو بخش: محاسبه‌گر و پنل مدیریت (بدون رمز).
 * - تنظیمات در حافظه محلی دستگاه می‌ماند و بلافاصله ذخیره می‌شود.
 * - هیچ درخواست شبکه‌ای در هیچ مرحله‌ای انجام نمی‌شود.
 */
export function App() {
  const [settings, setSettings] = useState<OfflineSettings>(() => loadSettings());
  const [view, setView] = useState<View>('calculator');

  const apply = useCallback((next: OfflineSettings) => {
    const saved = saveSettings(next);
    setSettings(saved);
  }, []);

  useEffect(() => {
    document.title = settings.appTitle || 'محاسبه‌گر هیراد باکس';
  }, [settings.appTitle]);

  const reset = () => {
    apply({ ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() });
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand__badge" aria-hidden="true">
            هـ
          </span>
          <span>
            {settings.appTitle}
            <span className="brand__sub" style={{ display: 'block' }}>
              نسخه آفلاین — بدون اینترنت
            </span>
          </span>
        </div>
        <nav className="nav" aria-label="بخش‌های برنامه">
          <button
            type="button"
            aria-current={view === 'calculator' ? 'page' : undefined}
            onClick={() => setView('calculator')}
          >
            محاسبه‌گر
          </button>
          <button type="button" aria-current={view === 'admin' ? 'page' : undefined} onClick={() => setView('admin')}>
            پنل مدیریت
          </button>
        </nav>
      </header>

      <main>
        {view === 'calculator' ? (
          <CalculatorPage key={settings.updatedAt} settings={settings} />
        ) : (
          <AdminPage settings={settings} onChange={apply} onReset={reset} />
        )}
      </main>

      {view === 'calculator' ? (
        <div className="footer-link no-print">
          <button type="button" className="btn" onClick={() => setView('admin')}>
            ⚙ پنل مدیریت
          </button>
        </div>
      ) : null}
    </div>
  );
}
