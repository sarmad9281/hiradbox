import { useCallback, useEffect, useMemo, useState } from 'react';
import { resolveNativeBridge } from './lib/native';
import { createAccessSession, type AccessSnapshot } from './lib/session';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './lib/storage';
import type { LicenseState, OfflineSettings } from './lib/types';
import { CalculatorPage } from './pages/CalculatorPage';
import { AdminPage } from './pages/AdminPage';
import { LicensePage } from './pages/LicensePage';
import { formatNumber } from '../engine/jalali';

type View = 'calculator' | 'admin' | 'license';

/** چند وقت یک‌بار وضعیت trial/مجوز دوباره ارزیابی شود */
const ACCESS_REFRESH_MS = 30_000;

/**
 * ریشه برنامه آفلاین.
 *
 * - سه بخش: محاسبه‌گر، پنل مدیریت، وضعیت مجوز.
 * - قفل آفلاین: مجوز معتبر (بررسی‌شده در Rust) یا دوره آزمایشی بومی؛ پس از
 *   پایان، فقط صفحه فعال‌سازی باز است و تنظیمات پاک نمی‌شود.
 * - تا پایان بررسی هنگام راه‌اندازی فقط «در حال بررسی…» دیده می‌شود؛ نه
 *   محاسبه‌گر و نه پنل.
 * - هیچ درخواست شبکه‌ای در هیچ مرحله‌ای انجام نمی‌شود.
 */
export function App() {
  const [settings, setSettings] = useState<OfflineSettings>(() => loadSettings());
  const [bridge] = useState(() => resolveNativeBridge());
  const [state, setState] = useState<AccessSnapshot>(() => ({
    phase: 'loading',
    access: null,
    device: null,
    local: {
      schemaVersion: 1,
      installationId: '',
      deviceId: null,
      trial: { startedAt: new Date(0).toISOString(), lastSeenAt: new Date(0).toISOString(), expired: false },
      license: null,
      licenseVerifiedAt: null,
    },
    preview: !bridge.available,
    trialSource: bridge.available ? 'native' : 'local',
    error: null,
  }));
  const [view, setView] = useState<View>('calculator');

  const session = useMemo(
    () =>
      createAccessSession({
        bridge,
        storage: window.localStorage,
        refreshMs: ACCESS_REFRESH_MS,
      }),
    [bridge],
  );

  useEffect(() => {
    const unsubscribe = session.subscribe(setState);
    void session.start().then(setState);
    return () => {
      unsubscribe();
      session.dispose();
    };
  }, [session]);

  /** بازبینی فوری هنگام برگشتن به برنامه (resume/focus) */
  useEffect(() => {
    const onFocus = () => {
      void session.refresh().then(setState);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [session]);

  useEffect(() => {
    document.title = settings.appTitle || 'محاسبه‌گر هیراد باکس';
  }, [settings.appTitle]);

  /**
   * فعال‌سازی مجوز؛ بررسی امضا در پوسته بومی (Rust) انجام می‌شود.
   * `activate` خطای فارسی یا null برمی‌گرداند.
   */
  const activate = useCallback(
    async (license: LicenseState): Promise<string | null> => {
      const error = await session.activate(license);
      setState(session.snapshot());
      return error;
    },
    [session],
  );

  const applySettings = useCallback((next: OfflineSettings) => {
    setSettings(saveSettings(next));
  }, []);

  const resetSettings = () => {
    applySettings({ ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() });
  };

  const loading = state.phase === 'loading';
  const locked = !state.access || !state.access.canUseApp;
  /** قفل یا بارگذاری: بدون توجه به انتخاب کاربر، تنها صفحه مناسب نمایش داده می‌شود */
  const activeView: View = loading ? 'license' : locked ? 'license' : view;
  const lockedNote = locked
    ? 'دسترسی به محاسبه و پنل مدیریت بسته است؛ برای ادامه مجوز رسمی را فعال کنید.'
    : undefined;

  const statusLabel = loading
    ? 'در حال بررسی…'
    : state.access?.state === 'licensed'
      ? 'مجوز فعال'
      : state.access?.state === 'trial'
        ? `آزمایشی — ${formatNumber(Math.max(0, Math.floor(state.access.trial.remainingMs / 3_600_000)))} ساعت باقی‌مانده`
        : 'دوره آزمایشی پایان یافته';

  return (
    <div className="app">
      <header className="topbar no-print">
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
            aria-current={activeView === 'calculator' ? 'page' : undefined}
            disabled={loading || locked}
            onClick={() => setView('calculator')}
          >
            محاسبه‌گر
          </button>
          <button
            type="button"
            aria-current={activeView === 'admin' ? 'page' : undefined}
            disabled={loading || locked}
            onClick={() => setView('admin')}
          >
            پنل مدیریت
          </button>
          <button
            type="button"
            aria-current={activeView === 'license' ? 'page' : undefined}
            onClick={() => setView('license')}
          >
            مجوز
          </button>
          <span className={`badge ${state.access?.state === 'licensed' ? 'badge--on' : 'badge--off'}`}>{statusLabel}</span>
        </nav>
      </header>

      <main>
        {loading || !state.access ? (
          <div className="layout layout--single">
            <div className="card" role="status" aria-live="polite">
              <p style={{ margin: 0 }}>در حال بررسی وضعیت دوره آزمایشی و مجوز…</p>
              <p className="tiny muted" style={{ marginBottom: 0 }}>
                بررسی امضا و وضعیت دوره آزمایشی روی همین دستگاه انجام می‌شود و به اینترنت نیازی ندارد.
              </p>
            </div>
          </div>
        ) : activeView === 'calculator' ? (
          <CalculatorPage key={settings.updatedAt} settings={settings} />
        ) : activeView === 'admin' ? (
          <AdminPage settings={settings} onChange={applySettings} onReset={resetSettings} lockedNote={lockedNote} />
        ) : (
          <LicensePage
            access={state.access}
            device={state.device}
            currentLicense={state.local.license}
            onActivate={activate}
            onBack={() => setView('calculator')}
            canGoBack={!locked}
          />
        )}
      </main>

      {activeView === 'calculator' && !locked ? (
        <div className="footer-link no-print">
          <button type="button" className="btn" onClick={() => setView('admin')}>
            ⚙ پنل مدیریت
          </button>
        </div>
      ) : null}
    </div>
  );
}
