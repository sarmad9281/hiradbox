import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeviceIdentity } from './lib/device';
import { nativeDeviceIdProvider, resolveDeviceIdentity, webDeviceIdProvider } from './lib/device';
import { resolveNativeBridge } from './lib/native';
import { decideAccess, touchTrial, type AccessDecision } from './lib/license';
import { DEFAULT_SETTINGS, loadLocalState, loadSettings, saveLocalState, saveSettings } from './lib/storage';
import type { LicenseState, LocalState, OfflineSettings } from './lib/types';
import { CalculatorPage } from './pages/CalculatorPage';
import { AdminPage } from './pages/AdminPage';
import { LicensePage } from './pages/LicensePage';
import { formatNumber } from '../engine/jalali';

type View = 'calculator' | 'admin' | 'license';

/**
 * پیام فارسی هر دلیل رد مجوز (سند §۱۴.۳).
 * امضا در پوسته بومی و با Ed25519 بررسی می‌شود؛ در مرورگر هیچ مجوزی پذیرفته نمی‌شود.
 */
const LICENSE_REASON_MESSAGES: Record<string, string> = {
  'device-mismatch': 'این مجوز برای دستگاه دیگری صادر شده است.',
  expired: 'این مجوز منقضی شده است.',
  'not-yet-valid': 'تاریخ شروع این مجوز در آینده است؛ ساعت دستگاه را بررسی کنید.',
  'bad-signature': 'امضای مجوز معتبر نیست (فایل دست‌کاری شده است).',
  'invalid-license': 'ساختار فایل مجوز درست نیست.',
  invalid: 'ساختار فایل مجوز درست نیست.',
  valid: '',
};

/**
 * ریشه برنامه آفلاین.
 *
 * - سه بخش: محاسبه‌گر، پنل مدیریت، وضعیت مجوز.
 * - قفل آفلاین: مجوز معتبر یا دوره آزمایشی؛ پس از پایان trial فقط صفحه
 *   فعال‌سازی باز است و تنظیمات پاک نمی‌شود.
 * - هیچ درخواست شبکه‌ای در هیچ مرحله‌ای انجام نمی‌شود.
 */
export function App() {
  const [settings, setSettings] = useState<OfflineSettings>(() => loadSettings());
  const [local, setLocal] = useState<LocalState>(() => {
    const loaded = loadLocalState();
    const touched = { ...loaded, trial: touchTrial(loaded.trial) };
    saveLocalState(touched);
    return touched;
  });
  const [bridge] = useState(() => resolveNativeBridge());
  const [device, setDevice] = useState<DeviceIdentity | null>(null);
  const [licenseCheck, setLicenseCheck] = useState<AccessDecision['license']>(null);
  const [view, setView] = useState<View>('calculator');

  /**
   * در پوسته بومی، وضعیت trial از فایل داده برنامه (نه localStorage) خوانده
   * می‌شود؛ بنابراین پاک‌کردن حافظه وب‌ویو دوره آزمایشی را از نو نمی‌کند.
   */
  useEffect(() => {
    let alive = true;
    void bridge.trialStatus().then((status) => {
      if (!alive || !status) return;
      if (status.state === 'expired' || status.state === 'clock-rollback') {
        setLocal((prev) => {
          if (prev.trial.expired) return prev;
          const next = { ...prev, trial: { ...prev.trial, expired: true } };
          saveLocalState(next);
          return next;
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [bridge]);

  // شناسه دستگاه یک بار و به‌صورت async محاسبه می‌شود
  useEffect(() => {
    let alive = true;
    const provider = bridge.available ? nativeDeviceIdProvider(bridge) : webDeviceIdProvider;
    void resolveDeviceIdentity(local, provider).then((identity) => {
      if (alive) setDevice(identity);
    });
    return () => {
      alive = false;
    };
    // فقط با installationId عوض می‌شود
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local.installationId, bridge]);

  const access: AccessDecision = useMemo(
    () => decideAccess(local.trial, licenseCheck),
    [local.trial, licenseCheck],
  );

  useEffect(() => {
    document.title = settings.appTitle || 'محاسبه‌گر هیراد باکس';
  }, [settings.appTitle]);

  /**
   * بررسی مجوز.
   *
   * منبع نهایی تصمیم: پوسته بومی (Rust). اگر Tauri در دسترس نباشد (پیش‌نمایش
   * مرورگر)، امضا با WebCrypto بررسی نمی‌شود و مجوز «تأیید نشده» می‌ماند —
   * این رفتار عمدی است تا در محیط بدون پوسته بومی هیچ مجوزی پذیرفته نشود.
   */
  const activate = useCallback(
    async (license: LicenseState): Promise<string | null> => {
      if (!device) return 'شناسه دستگاه هنوز آماده نیست؛ چند لحظه بعد دوباره تلاش کنید.';

      const check = await bridge.verifyLicense(license, device.deviceId).catch(() => ({
        ok: false,
        reason: 'invalid-license' as const,
        expiresAt: null,
        customerName: null,
      }));
      if (!check.ok) {
        return LICENSE_REASON_MESSAGES[check.reason] ?? 'مجوز پذیرفته نشد.';
      }

      const nextLocal: LocalState = { ...local, license, licenseVerifiedAt: new Date().toISOString() };
      saveLocalState(nextLocal);
      setLocal(nextLocal);
      setLicenseCheck({ ok: true, reason: 'valid', expiresAt: new Date(license.expiresAt), customerName: license.customerName });
      return null;
    },
    [bridge, device, local],
  );

  const applySettings = useCallback((next: OfflineSettings) => {
    setSettings(saveSettings(next));
  }, []);

  const resetSettings = () => {
    applySettings({ ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() });
  };

  const locked = !access.canUseApp;
  /** قفل: بدون توجه به انتخاب کاربر، تنها صفحه فعال‌سازی نمایش داده می‌شود */
  const activeView: View = locked ? 'license' : view;
  const lockedNote = locked
    ? 'دوره آزمایشی به پایان رسیده است؛ برای تغییر تنظیمات ابتدا مجوز رسمی را فعال کنید.'
    : undefined;

  const statusLabel =
    access.state === 'licensed'
      ? 'مجوز فعال'
      : access.state === 'trial'
        ? `آزمایشی — ${formatNumber(Math.max(0, Math.floor(access.trial.remainingMs / 3_600_000)))} ساعت باقی‌مانده`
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
            disabled={locked}
            onClick={() => setView('calculator')}
          >
            محاسبه‌گر
          </button>
          <button
            type="button"
            aria-current={activeView === 'admin' ? 'page' : undefined}
            disabled={locked}
            onClick={() => setView('admin')}
          >
            پنل مدیریت
          </button>
          <button type="button" aria-current={activeView === 'license' ? 'page' : undefined} onClick={() => setView('license')}>
            مجوز
          </button>
          <span className={`badge ${access.state === 'licensed' ? 'badge--on' : 'badge--off'}`}>{statusLabel}</span>
        </nav>
      </header>

      <main>
        {activeView === 'calculator' ? (
          <CalculatorPage key={settings.updatedAt} settings={settings} />
        ) : activeView === 'admin' ? (
          <AdminPage settings={settings} onChange={applySettings} onReset={resetSettings} lockedNote={lockedNote} />
        ) : (
          <LicensePage
            access={access}
            device={device}
            currentLicense={local.license}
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
