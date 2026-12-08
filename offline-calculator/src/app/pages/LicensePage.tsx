import { useRef, useState } from 'react';
import { Alert, Card, TextField } from '../components/fields';
import { LICENSE_REASON_LABELS, TRIAL_HOURS, TRIAL_MS, parseLicenseFile, type AccessDecision } from '../lib/license';
import type { DeviceIdentity } from '../lib/device';
import type { LicenseState } from '../lib/types';

/**
 * صفحه فعال‌سازی و وضعیت مجوز.
 *
 * کاملاً آفلاین: شناسه دستگاه قابل کپی است، کد مجوز به‌صورت متن یا فایل وارد
 * می‌شود و امضا محلی بررسی می‌شود. هیچ درخواست شبکه‌ای وجود ندارد.
 */
export function LicensePage({
  access,
  device,
  currentLicense,
  onActivate,
  onBack,
  canGoBack,
}: {
  access: AccessDecision;
  device: DeviceIdentity | null;
  currentLicense: LicenseState | null;
  onActivate: (license: LicenseState) => Promise<string | null>;
  onBack: () => void;
  canGoBack: boolean;
}) {
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const trialDays = Math.ceil(TRIAL_MS / (24 * 60 * 60 * 1000));
  const remainingHours = Math.max(0, Math.floor(access.trial.remainingMs / (60 * 60 * 1000)));

  const activate = async (license: LicenseState) => {
    const error = await onActivate(license);
    if (error) {
      setMessage({ kind: 'error', text: error });
      return;
    }
    setMessage({ kind: 'ok', text: 'مجوز با موفقیت فعال شد.' });
  };

  const submitCode = async () => {
    const parsed = parseLicenseFile(code);
    if (!parsed.ok) {
      setMessage({ kind: 'error', text: parsed.error });
      return;
    }
    await activate(parsed.license);
  };

  const copyDeviceId = async () => {
    if (!device) return;
    try {
      await navigator.clipboard.writeText(device.deviceId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setMessage({ kind: 'error', text: 'کپی خودکار ممکن نشد؛ شناسه را دستی انتخاب و کپی کنید.' });
    }
  };

  return (
    <div className="layout layout--single">
      <div>
        <Alert kind={access.state === 'trial-expired' ? 'warn' : 'info'} title="وضعیت دسترسی:">
          {access.state === 'licensed'
            ? `مجوز فعال است${access.license?.customerName ? ` — ${access.license.customerName}` : ''}${
                access.license?.expiresAt ? ` (تا ${access.license.expiresAt.toISOString().slice(0, 10)})` : ''
              }`
            : access.state === 'trial'
              ? `دوره آزمایشی ${trialDays} روزه فعال است؛ حدود ${remainingHours} ساعت باقی مانده.`
              : access.message}
        </Alert>

        {access.license && !access.license.ok ? (
          <Alert kind="error" title="مجوز ثبت‌شده پذیرفته نشد:">
            {LICENSE_REASON_LABELS[access.license.reason]}
          </Alert>
        ) : null}

        <Card title="شناسه این دستگاه" hint="برای صدور مجوز، همین شناسه را برای پشتیبانی ارسال کنید.">
          <div className="device-id">
            <code dir="ltr" id="device-id-value">
              {device?.deviceId ?? 'در حال محاسبه…'}
            </code>
            <button type="button" className="btn btn--small" onClick={copyDeviceId} disabled={!device}>
              {copied ? 'کپی شد' : 'کپی'}
            </button>
          </div>
          <p className="tiny muted" style={{ marginBottom: 0 }}>
            {device?.sourceLabel ?? ''}
            {' — '}
            شناسه خام سخت‌افزاری نمایش داده نمی‌شود؛ فقط هش آن با namespace برنامه استفاده می‌شود.
          </p>
        </Card>

        <Card title="فعال‌سازی با فایل مجوز">
          <div className="row">
            <button type="button" className="btn btn--primary" onClick={() => fileRef.current?.click()}>
              انتخاب فایل مجوز
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json,.lic,.txt"
              style={{ display: 'none' }}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                if (file.size > 64 * 1024) {
                  setMessage({ kind: 'error', text: 'حجم فایل مجوز بیش از حد مجاز است.' });
                  return;
                }
                const parsed = parseLicenseFile(await file.text());
                if (!parsed.ok) {
                  setMessage({ kind: 'error', text: parsed.error });
                  return;
                }
                await activate(parsed.license);
              }}
            />
            <span className="tiny muted">فایل مجوز را به‌صورت آفلاین دریافت کرده‌اید.</span>
          </div>
        </Card>

        <Card title="یا ورود کد مجوز" hint="محتوای فایل JSON مجوز را اینجا بچسبانید.">
          <TextField label="کد مجوز" value={code} onChange={setCode} dir="ltr" placeholder='{"licenseVersion":1,...}' />
          <div className="row" style={{ marginTop: '0.6rem' }}>
            <button type="button" className="btn" onClick={submitCode} disabled={code.trim() === ''}>
              بررسی و فعال‌سازی
            </button>
          </div>
        </Card>

        {message ? <Alert kind={message.kind === 'ok' ? 'ok' : 'error'}>{message.text}</Alert> : null}

        {currentLicense ? (
          <Card title="مجوز ثبت‌شده">
            <dl className="kv">
              <dt>مشتری</dt>
              <dd>{currentLicense.customerName || '—'}</dd>
              <dt>شناسه مجوز</dt>
              <dd dir="ltr">{currentLicense.licenseId}</dd>
              <dt>تاریخ صدور</dt>
              <dd>{currentLicense.issuedAt.slice(0, 10)}</dd>
              <dt>تاریخ پایان</dt>
              <dd>{currentLicense.expiresAt.slice(0, 10)}</dd>
              <dt>نسخه</dt>
              <dd>{currentLicense.edition}</dd>
            </dl>
          </Card>
        ) : null}

        <Card title="اگر مجوز ندارید">
          <p className="tiny" style={{ marginTop: 0 }}>
            دوره آزمایشی {TRIAL_HOURS} ساعت از اولین اجرای برنامه است. پس از پایان، محاسبه و پنل مدیریت قفل می‌شوند ولی
            تنظیمات و نرخ‌های ثبت‌شده پاک نمی‌شوند و بعد از فعال‌سازی دوباره در دسترس‌اند.
          </p>
          <p className="tiny muted" style={{ marginBottom: 0 }}>
            محدودیت واقعی: این قفل کاملاً آفلاین است؛ حذف داده برنامه یا دست‌کاری فایل اجرایی می‌تواند برای یک فرد فنی
            راه دورزدن ایجاد کند. ادعای امنیت مطلق نداریم.
          </p>
        </Card>

        {canGoBack ? (
          <div className="row">
            <button type="button" className="btn" onClick={onBack}>
              بازگشت
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
