import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import type { AppSettings, QuantityPercentTier, QuantityRateTier } from '../../shared/types';
import { Alert, Button, CheckboxField, ErrorState, Loading, NumberField, PageHeader, TextField } from '../components/ui';
import { formatJalaliDateTime } from '../lib/format';

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi<AppSettings>('/settings');
  const toast = useToast();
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

  const updateWasteTier = (tierKey: 'boardWasteTiers' | 'coverWasteTiers', index: number, key: keyof QuantityPercentTier, value: number) => {
    update(tierKey, form[tierKey].map((tier, itemIndex) => (itemIndex === index ? { ...tier, [key]: value } : tier)));
  };

  const addWasteTier = (tierKey: 'boardWasteTiers' | 'coverWasteTiers') => {
    const tiers = form[tierKey];
    const last = tiers[tiers.length - 1];
    update(tierKey, [...tiers, { minQuantity: (last?.minQuantity ?? 0) + 1000, percent: last?.percent ?? 0 }]);
  };

  const removeWasteTier = (tierKey: 'boardWasteTiers' | 'coverWasteTiers', index: number) =>
    update(tierKey, form[tierKey].filter((_, itemIndex) => itemIndex !== index));

  const updatePrintTier = (index: number, key: keyof QuantityRateTier, value: number) => {
    update(
      'fourColorPrintTiers',
      form.fourColorPrintTiers.map((tier, itemIndex) => (itemIndex === index ? { ...tier, [key]: value } : tier)),
    );
  };

  const addPrintTier = () => {
    const last = form.fourColorPrintTiers[form.fourColorPrintTiers.length - 1];
    update('fourColorPrintTiers', [
      ...form.fourColorPrintTiers,
      { minQuantity: (last?.minQuantity ?? 0) + 1000, ratePerBoxToman: last?.ratePerBoxToman ?? 0 },
    ]);
  };

  const removePrintTier = (index: number) =>
    update('fourColorPrintTiers', form.fourColorPrintTiers.filter((_, itemIndex) => itemIndex !== index));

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
      setDraft(null);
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

  const asNumber = (value: number | '') => (value === '' ? 0 : value);

  return (
    <>
      <PageHeader
        title="تنظیمات پایه و قیمت‌گذاری"
        subtitle="پیش‌فرض‌های اولیهٔ فرم استعلام — فقط مدیر؛ مقادیر هر استعلام در خود فرم قابل ویرایش‌اند و نرخ‌های مقوا/روکش در بخش «نرخ‌ها» ثبت می‌شوند"
        actions={
          <Link to="/audit" className="btn btn--sm">
            گزارش تغییرات
          </Link>
        }
      />

      <Alert kind="warning" title="تغییر نرخ‌ها">
        تنظیمات جدید روی محاسبه‌های آینده اثر می‌گذارد. استعلام نهایی‌شده نرخ‌ها، مقادیر و نتیجه همان لحظه را در snapshot نگه می‌دارد؛
        تغییر بعدی روی آن اعمال نمی‌شود. هر تغییر در گزارش رویدادها ثبت می‌شود.
      </Alert>
      {formError ? <Alert kind="error">{formError}</Alert> : null}

      <form onSubmit={submit} noValidate>
        <div className="card">
          <h2 className="card__title">ثابت‌های فرمول ابعاد</h2>
          <div className="grid grid--3">
            <NumberField
              label="BOARD_TRIM"
              value={form.boardTrimMm}
              onChange={(value) => update('boardTrimMm', asNumber(value))}
              suffix="mm"
              required
              error={fieldErrors.boardTrimMm}
            />
            <NumberField
              label="LID_CLEARANCE"
              value={form.lidClearanceMm}
              onChange={(value) => update('lidClearanceMm', asNumber(value))}
              suffix="mm"
              required
              error={fieldErrors.lidClearanceMm}
            />
            <NumberField
              label="COVER_TURN_IN"
              value={form.coverTurnInMm}
              onChange={(value) => update('coverTurnInMm', asNumber(value))}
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
          <h2 className="card__title">نرخ کاغذ گلاسه و سلفون</h2>
          <div className="grid grid--3">
            <NumberField
              label="گرماژ کاغذ گلاسه"
              value={form.coverPaperGsm}
              onChange={(value) => update('coverPaperGsm', asNumber(value))}
              suffix="g/m²"
              required
              error={fieldErrors.coverPaperGsm}
            />
            <NumberField
              label="قیمت هر گرم کاغذ"
              value={form.coverPaperPricePerGramToman}
              onChange={(value) => update('coverPaperPricePerGramToman', asNumber(value))}
              suffix="تومان"
              required
              error={fieldErrors.coverPaperPricePerGramToman}
            />
            <NumberField
              label="نرخ سلفون"
              value={form.cellophanePricePerCm2Toman}
              onChange={(value) => update('cellophanePricePerCm2Toman', asNumber(value))}
              suffix="تومان/cm²"
              required
              error={fieldErrors.cellophanePricePerCm2Toman}
            />
          </div>
          <p className="tiny muted mb-0">
            گلاسه: (عرض شیت × طول شیت بر حسب متر × گرماژ × قیمت هر گرم) + (مساحت بر حسب cm² × نرخ سلفون). شیت‌های گلاسه ۵۰×۷۰ و
            ۴۵×۶۰ با همین فرمول قیمت‌گذاری می‌شوند.
          </p>
        </div>

        <div className="card">
          <div className="card__header">
            <div>
          <h2 className="card__title">پلکان پرت مقوا</h2>
          <p className="card__subtitle">بر اساس تیراژ سفارش؛ برای محاسبه تعداد و هزینه ورق‌های مقوا استفاده می‌شود.</p>
            </div>
            <Button type="button" size="sm" onClick={() => addWasteTier('boardWasteTiers')}>
              ＋ بازه
            </Button>
          </div>
          <CheckboxField
            label="اجازه چرخاندن قطعات مقوا ۹۰ درجه"
            checked={form.allowBoardRotation}
            onChange={(checked) => update('allowBoardRotation', checked)}
            hint="روشن: چیدمان می‌تواند قطعات را بچرخاند تا تعداد بیشتری جا شود. خاموش: فقط جهت اصلی قطعه بررسی می‌شود."
          />
          {fieldErrors.boardWasteTiers ? <p className="field__error">{fieldErrors.boardWasteTiers}</p> : null}
          <div className="grid grid--2">
            {form.boardWasteTiers.map((tier, index) => (
              <div className="card" key={`board-waste-${index}`} style={{ marginBottom: 0 }}>
                <div className="grid grid--2">
                  <NumberField
                    label="حداقل تیراژ"
                    value={tier.minQuantity}
                    onChange={(value) => updateWasteTier('boardWasteTiers', index, 'minQuantity', asNumber(value))}
                    suffix="عدد"
                    integer
                    min={1}
                    required
                    disabled={index === 0}
                    hint={index === 0 ? 'آغاز پلکان از ۱' : undefined}
                  />
                  <NumberField
                    label="درصد خرابی"
                    value={tier.percent}
                    onChange={(value) => updateWasteTier('boardWasteTiers', index, 'percent', asNumber(value))}
                    suffix="٪"
                    required
                  />
                </div>
                {index > 0 ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => removeWasteTier('boardWasteTiers', index)}>
                    حذف بازه
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card__header">
            <div>
              <h2 className="card__title">پلکان پرت روکش</h2>
              <p className="card__subtitle">بر اساس تیراژ سفارش؛ برای محاسبه تعداد و هزینه ورق‌های روکش استفاده می‌شود.</p>
            </div>
            <Button type="button" size="sm" onClick={() => addWasteTier('coverWasteTiers')}>
              ＋ بازه
            </Button>
          </div>
          {fieldErrors.coverWasteTiers ? <p className="field__error">{fieldErrors.coverWasteTiers}</p> : null}
          <div className="grid grid--2">
            {form.coverWasteTiers.map((tier, index) => (
              <div className="card" key={`cover-waste-${index}`} style={{ marginBottom: 0 }}>
                <div className="grid grid--2">
                  <NumberField
                    label="حداقل تیراژ"
                    value={tier.minQuantity}
                    onChange={(value) => updateWasteTier('coverWasteTiers', index, 'minQuantity', asNumber(value))}
                    suffix="عدد"
                    integer
                    min={1}
                    required
                    disabled={index === 0}
                    hint={index === 0 ? 'آغاز پلکان از ۱' : undefined}
                  />
                  <NumberField
                    label="درصد خرابی"
                    value={tier.percent}
                    onChange={(value) => updateWasteTier('coverWasteTiers', index, 'percent', asNumber(value))}
                    suffix="٪"
                    required
                  />
                </div>
                {index > 0 ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => removeWasteTier('coverWasteTiers', index)}>
                    حذف بازه
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card__header">
            <div>
              <h2 className="card__title">چاپ چهاررنگ</h2>
              <p className="card__subtitle">هزینه چاپ به‌ازای هر جعبه در پلکان تیراژ به‌علاوه چهار زینک محاسبه می‌شود.</p>
            </div>
            <Button type="button" size="sm" onClick={addPrintTier}>
              ＋ بازه
            </Button>
          </div>
          <NumberField
            label="قیمت هر زینک"
            value={form.fourColorZincPricePerPlateToman}
            onChange={(value) => update('fourColorZincPricePerPlateToman', asNumber(value))}
            suffix="تومان"
            integer
            required
            error={fieldErrors.fourColorZincPricePerPlateToman}
            hint="عدد اولیه ۱٬۰۰۰٬۰۰۰ تومان (تأیید کارفرما برای شیت ۳۵×۵۰) است؛ نرخ زینک به سایز شیت وابسته است و برای سایزهای دیگر باید تغییر کند. هزینه چهار زینک مستقل از نرخ چاپ تیراژی است."
          />
          {fieldErrors.fourColorPrintTiers ? <p className="field__error">{fieldErrors.fourColorPrintTiers}</p> : null}
          <div className="grid grid--2">
            {form.fourColorPrintTiers.map((tier, index) => (
              <div className="card" key={`print-${index}`} style={{ marginBottom: 0 }}>
                <div className="grid grid--2">
                  <NumberField
                    label="حداقل تیراژ"
                    value={tier.minQuantity}
                    onChange={(value) => updatePrintTier(index, 'minQuantity', asNumber(value))}
                    suffix="عدد"
                    integer
                    min={1}
                    required
                    disabled={index === 0}
                    hint={index === 0 ? 'آغاز پلکان از ۱' : undefined}
                  />
                  <NumberField
                    label="نرخ چاپ هر جعبه"
                    value={tier.ratePerBoxToman}
                    onChange={(value) => updatePrintTier(index, 'ratePerBoxToman', asNumber(value))}
                    suffix="تومان"
                    integer
                    required
                  />
                </div>
                {index > 0 ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => removePrintTier(index)}>
                    حذف بازه
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
          <Alert kind="info">
            نرخ صفر تا زمانی که مدیر قیمت واقعی چاپ را ثبت کند در دسترس است؛ با نرخ صفر، نهایی‌سازی سفارش چهاررنگ انجام نمی‌شود.
          </Alert>
        </div>

        <div className="card">
          <h2 className="card__title">UV موضعی</h2>
          <div className="grid grid--3">
            <NumberField
              label="نرخ UV هر جعبه"
              value={form.uvPricePerBoxToman}
              onChange={(value) => update('uvPricePerBoxToman', asNumber(value))}
              suffix="تومان"
              integer
              required
              error={fieldErrors.uvPricePerBoxToman}
            />
            <NumberField
              label="حداقل تیراژ"
              value={form.uvMinimumQuantity}
              onChange={(value) => update('uvMinimumQuantity', asNumber(value))}
              suffix="عدد"
              integer
              required
              error={fieldErrors.uvMinimumQuantity}
            />
            <NumberField
              label="هزینه شابلون هر سفارش"
              value={form.uvStencilCostToman}
              onChange={(value) => update('uvStencilCostToman', asNumber(value))}
              suffix="تومان"
              integer
              required
              error={fieldErrors.uvStencilCostToman}
            />
          </div>
          <p className="tiny muted mb-0">
            هزینه فیلم در تنظیمات ثابت نمی‌شود؛ مبلغ واقعی هر سفارش در فرم استعلام به‌صورت دستی وارد خواهد شد.
          </p>
        </div>

        <div className="card">
          <h2 className="card__title">پیش‌فرض‌های استعلام</h2>
          <div className="grid grid--3">
            <NumberField
              label="درصد سود پیش‌فرض"
              value={form.defaultProfitPercent}
              onChange={(value) => update('defaultProfitPercent', asNumber(value))}
              suffix="٪"
              required
              error={fieldErrors.defaultProfitPercent}
            />
            <NumberField
              label="درصد مالیات پیش‌فرض"
              value={form.defaultTaxPercent}
              onChange={(value) => update('defaultTaxPercent', asNumber(value))}
              suffix="٪"
              required
              error={fieldErrors.defaultTaxPercent}
            />
            <NumberField
              label="مدت اعتبار پیش‌فاکتور"
              value={form.quoteValidityDays}
              onChange={(value) => update('quoteValidityDays', asNumber(value))}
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
