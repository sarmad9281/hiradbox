import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import type { AppSettings } from '../../shared/types';
import { Alert, Button, ErrorState, Loading, NumberField, PageHeader, TextField } from '../components/ui';
import { formatJalaliDateTime } from '../lib/format';

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi<AppSettings>('/settings');
  const toast = useToast();
  // مقدار فرم مستقیماً از دادهٔ سرور مشتق می‌شود؛ ویرایش‌های کاربر روی آن اعمال می‌شوند
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const form = draft ?? data;

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!form) return null;

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setDraft((prev) => ({ ...(prev ?? data!), [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const payload = { ...form };
      delete (payload as Partial<AppSettings>).updatedAt;
      await api.put<AppSettings>('/settings', payload);
      toast.success('تنظیمات ذخیره شد.');
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ذخیره تنظیمات ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="تنظیمات پایه"
        subtitle="ثابت‌های فرمول و اطلاعات سربرگ — فقط مدیر"
        actions={
          <Link to="/audit" className="btn btn--sm">
            گزارش تغییرات
          </Link>
        }
      />

      <Alert kind="warning" title="تغییر ثابت‌های فرمول">
        تغییر ثابت‌های فرمول فقط روی استعلام‌های جدید اثر دارد. استعلام‌های نهایی‌شده اعداد خود را از snapshot
        نگه می‌دارند. هر تغییر در گزارش رویدادها (audit) ثبت می‌شود.
      </Alert>

      {formError ? <Alert kind="error">{formError}</Alert> : null}

      <form onSubmit={submit} noValidate>
        <div className="card">
          <h2 className="card__title">ثابت‌های فرمول</h2>
          <div className="grid grid--3">
            <NumberField
              label="BOARD_TRIM"
              value={form.boardTrimMm}
              onChange={(value) => update('boardTrimMm', value === '' ? 0 : value)}
              suffix="mm"
              required
              error={fieldErrors.boardTrimMm}
            />
            <NumberField
              label="LID_CLEARANCE"
              value={form.lidClearanceMm}
              onChange={(value) => update('lidClearanceMm', value === '' ? 0 : value)}
              suffix="mm"
              required
              error={fieldErrors.lidClearanceMm}
            />
            <NumberField
              label="COVER_TURN_IN"
              value={form.coverTurnInMm}
              onChange={(value) => update('coverTurnInMm', value === '' ? 0 : value)}
              suffix="mm"
              required
              error={fieldErrors.coverTurnInMm}
            />
          </div>
          <p className="tiny muted mb-0">
            مقوای کفی: W + ۲×Hbase + BOARD_TRIM — مقوای درب: W + LID_CLEARANCE + ۲×Hlid + BOARD_TRIM — روکش‌ها با
            COVER_TURN_IN به‌جای BOARD_TRIM
          </p>
        </div>

        <div className="card">
          <h2 className="card__title">پیش‌فرض‌های استعلام</h2>
          <div className="grid grid--3">
            <NumberField
              label="درصد سود پیش‌فرض"
              value={form.defaultProfitPercent}
              onChange={(value) => update('defaultProfitPercent', value === '' ? 0 : value)}
              suffix="٪"
              required
              error={fieldErrors.defaultProfitPercent}
            />
            <NumberField
              label="درصد مالیات پیش‌فرض"
              value={form.defaultTaxPercent}
              onChange={(value) => update('defaultTaxPercent', value === '' ? 0 : value)}
              suffix="٪"
              required
              error={fieldErrors.defaultTaxPercent}
            />
            <NumberField
              label="مدت اعتبار پیش‌فاکتور"
              value={form.quoteValidityDays}
              onChange={(value) => update('quoteValidityDays', value === '' ? 0 : value)}
              suffix="روز"
              integer
              required
              error={fieldErrors.quoteValidityDays}
            />
          </div>
        </div>

        <div className="card">
          <h2 className="card__title">سربرگ هیراد باکس</h2>
          <div className="grid grid--3">
            <TextField
              label="نام شرکت"
              value={form.companyName}
              onChange={(value) => update('companyName', value)}
              required
              error={fieldErrors.companyName}
            />
            <TextField
              label="تلفن شرکت"
              value={form.companyPhone}
              onChange={(value) => update('companyPhone', value)}
              error={fieldErrors.companyPhone}
              dir="ltr"
            />
            <TextField
              label="شناسه ملی"
              value={form.companyNationalId}
              onChange={(value) => update('companyNationalId', value)}
              error={fieldErrors.companyNationalId}
              dir="ltr"
            />
          </div>
          <TextField
            label="آدرس"
            value={form.companyAddress}
            onChange={(value) => update('companyAddress', value)}
            error={fieldErrors.companyAddress}
          />
          <TextField
            label="توضیح سربرگ"
            value={form.companyNote}
            onChange={(value) => update('companyNote', value)}
            error={fieldErrors.companyNote}
            hint="متن کوتاهی که در پایین سربرگ پیش‌فاکتور چاپ می‌شود."
          />
        </div>

        <div className="row">
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'در حال ذخیره…' : 'ذخیره تنظیمات'}
          </Button>
          <span className="tiny muted">آخرین به‌روزرسانی: {formatJalaliDateTime(form.updatedAt)}</span>
        </div>
      </form>
    </>
  );
}
