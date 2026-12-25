import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useAuth } from '../lib/auth-hooks';
import { useToast } from '../lib/toast-hooks';
import type { AppSettings, QuantityPercentTier, QuantityRateTier } from '../../shared/types';
import { Alert, Button, CheckboxField, ErrorState, Loading, NumberField, PageHeader, TextareaField, TextField } from '../components/ui';
import { formatJalaliDateTime } from '../lib/format';

export default function SettingsPage() {
  const { user, packages, reloadPackages } = useAuth();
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

  /**
   * فعال‌سازی پکیج‌ها به‌ترتیب: روشن‌کردن پکیج بالاتر، پکیج‌های زیربنایی‌اش را
   * خودکار روشن می‌کند و خاموش‌کردن هر پکیج، پکیج‌های وابسته به آن را خاموش می‌کند.
   * پکیج ۴ (کسب‌وکار) نیازمند ۱ تا ۳ و پکیج ۵ (حرفه‌ای) نیازمند ۴ است.
   */
  const updatePackage = (
    key:
      | 'packageCustomerEnabled'
      | 'packageInvoiceEnabled'
      | 'packageBusinessEnabled'
      | 'packageProfessionalEnabled',
    checked: boolean,
  ) => {
    const next: AppSettings = { ...(draft ?? data!), packageBaseEnabled: true };
    next[key] = checked;
    if (checked) {
      if (key === 'packageBusinessEnabled' || key === 'packageProfessionalEnabled') {
        next.packageCustomerEnabled = true;
        next.packageInvoiceEnabled = true;
        next.packageBusinessEnabled = true;
      }
    } else if (key === 'packageCustomerEnabled' || key === 'packageInvoiceEnabled') {
      next.packageBusinessEnabled = false;
      next.packageProfessionalEnabled = false;
    } else if (key === 'packageBusinessEnabled') {
      next.packageProfessionalEnabled = false;
    }
    setDraft(next);
  };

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
      await reloadPackages();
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
          packages.professional ? (
            <Link to="/audit" className="btn btn--sm">
              گزارش تغییرات
            </Link>
          ) : undefined
        }
      />

      <Alert kind="warning" title="تغییر نرخ‌ها">
        تنظیمات جدید روی محاسبه‌های آینده اثر می‌گذارد. استعلام نهایی‌شده نرخ‌ها، مقادیر و نتیجه همان لحظه را در snapshot نگه می‌دارد؛
        تغییر بعدی روی آن اعمال نمی‌شود. هر تغییر در گزارش رویدادها ثبت می‌شود.
      </Alert>
      {formError ? <Alert kind="error">{formError}</Alert> : null}

      <form onSubmit={submit} noValidate>
        {user?.isPrimary ? (
          <div className="card">
            <h2 className="card__title">پکیج فعال سیستم</h2>
            <p className="card__subtitle">
              این بخش فقط در حساب اصلی دیده می‌شود. پکیج‌ها به‌ترتیب فعال می‌شوند: با فعال‌کردن پکیج کسب‌وکار
              (۴)، پکیج‌های پایه، مشتری و فاکتور خودکار فعال می‌شوند و پکیج کارگاهی ـ حرفه‌ای (۵) روی آن‌ها سوار
              می‌شود. برای نمایش دمو به مشتری، پکیج پایین‌تر را انتخاب کنید تا بخش‌های بالاتر در منو و صفحه‌ها
              برای کاربران غیراصلی مخفی شوند؛ حساب اصلی (مالک) با هیچ پکیجی محدود نمی‌شود و همه گزینه‌ها همیشه
              برایش باز است. پیش‌فرض کارخانه، فعال بودن هر ۵ پکیج است.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <CheckboxField
                label="۱. پایه ـ استعلام قیمت"
                checked
                disabled
                onChange={() => undefined}
                hint="محاسبه و نمایش قیمت برای مدل انتخابی؛ زیربنای همه پکیج‌هاست و همیشه فعال است."
              />
              <CheckboxField
                label="۲. مشتری ـ پرونده و سابقه"
                checked={form.packageCustomerEnabled}
                onChange={(v) => updatePackage('packageCustomerEnabled', v)}
                hint="پایه + ثبت و جستجوی مشتری و ذخیره سوابق استعلام؛ فاکتور شامل نیست."
              />
              <CheckboxField
                label="۳. فاکتور ـ خروجی چاپی"
                checked={form.packageInvoiceEnabled}
                onChange={(v) => updatePackage('packageInvoiceEnabled', v)}
                hint="پایه + فاکتور/پیش‌فاکتور چاپی یا PDF؛ در این پکیج مشخصات مشتری برای هر فاکتور به‌صورت دستی وارد می‌شود."
              />
              <CheckboxField
                label="۴. کسب‌وکار ـ ترکیبی"
                checked={form.packageBusinessEnabled}
                onChange={(v) => updatePackage('packageBusinessEnabled', v)}
                hint="پایه + پرونده و سابقه مشتری + فاکتور/پیش‌فاکتور و خروجی چاپی/PDF؛ برای فعال‌شدن آن، پکیج‌های ۱ تا ۳ باید فعال باشند."
              />
              <CheckboxField
                label="۵. کارگاهی ـ حرفه‌ای"
                checked={form.packageProfessionalEnabled}
                onChange={(v) => updatePackage('packageProfessionalEnabled', v)}
                hint="پکیج کسب‌وکار + گزارش کارگاهی، نقش کاربران و خروجی‌های اضافه."
              />
            </div>
          </div>
        ) : null}

        {user?.isPrimary ? (
          <div className="card">
            <h2 className="card__title">صفحه اول و راه‌های ارتباطی</h2>
            <p className="card__subtitle">
              این اطلاعات در پایین صفحه اول عمومی سایت (بدون ورود) نمایش داده می‌شود و فقط حساب اصلی می‌تواند
              تغییرشان دهد. لینک یا شماره خالی نمایش داده نمی‌شود.
            </p>
            <TextareaField
              label="متن معرفی بالای راه‌های ارتباطی"
              value={form.landingIntroText}
              onChange={(value) => update('landingIntroText', value)}
              rows={3}
              hint="پاراگرافی که بالای راه‌های ارتباطی در پایین صفحه اول دیده می‌شود."
            />
            <div className="grid grid--2">
              <TextField
                label="متن سازنده زیر کپی‌رایت (ساخته شده توسط)"
                value={form.makerCreditText}
                onChange={(value) => update('makerCreditText', value)}
                placeholder="ساخته شده توسط SARMAD"
                hint="این متن زیر جمله کپی‌رایت دیده می‌شود و با کلیک روی آن راه‌های ارتباطی سازنده نمایش داده می‌شود. خالی‌کردن آن، گزینه را پنهان می‌کند."
              />
              <TextField
                label="تلگرام سازنده"
                value={form.makerTelegramUrl}
                onChange={(value) => update('makerTelegramUrl', value)}
                placeholder="https://t.me/…"
                dir="ltr"
              />
              <TextField
                label="واتساپ سازنده"
                value={form.makerWhatsappUrl}
                onChange={(value) => update('makerWhatsappUrl', value)}
                placeholder="https://wa.me/…"
                dir="ltr"
              />
              <TextField
                label="اینستاگرام سازنده"
                value={form.makerInstagramUrl}
                onChange={(value) => update('makerInstagramUrl', value)}
                placeholder="https://instagram.com/…"
                dir="ltr"
              />
              <TextField
                label="وب‌سایت سازنده"
                value={form.makerWebsiteUrl}
                onChange={(value) => update('makerWebsiteUrl', value)}
                placeholder="https://…"
                dir="ltr"
              />
              <TextField
                label="جمله کپی‌رایت پایین صفحه اول"
                value={form.contactFooterText}
                onChange={(value) => update('contactFooterText', value)}
                placeholder="© ۱۴۰۵ هیراد باکس — تمامی حقوق این وب‌سایت متعلق به … است."
                hint="این جمله در پایین‌ترین بخش صفحه اول (خط کپی‌رایت) نمایش داده می‌شود."
              />
              <TextField
                label="آدرس مجموعه"
                value={form.contactAddress}
                onChange={(value) => update('contactAddress', value)}
                placeholder="شهر، خیابان، …"
              />
              <TextField
                label="تلفن ۱"
                value={form.contactPhone1}
                onChange={(value) => update('contactPhone1', value)}
                placeholder="09337777987"
                dir="ltr"
              />
              <TextField
                label="تلفن ۲"
                value={form.contactPhone2}
                onChange={(value) => update('contactPhone2', value)}
                placeholder="02136230270"
                dir="ltr"
              />
              <TextField
                label="تلفن ۳"
                value={form.contactPhone3}
                onChange={(value) => update('contactPhone3', value)}
                placeholder="09121255793"
                dir="ltr"
              />
              <TextField
                label="لینک واتساپ"
                value={form.contactWhatsappUrl}
                onChange={(value) => update('contactWhatsappUrl', value)}
                placeholder="https://wa.me/989121234567"
                dir="ltr"
              />
              <TextField
                label="لینک اینستاگرام"
                value={form.contactInstagramUrl}
                onChange={(value) => update('contactInstagramUrl', value)}
                placeholder="https://instagram.com/…"
                dir="ltr"
              />
              <TextField
                label="لینک تلگرام"
                value={form.contactTelegramUrl}
                onChange={(value) => update('contactTelegramUrl', value)}
                placeholder="https://t.me/…"
                dir="ltr"
              />
              <TextField
                label="لینک وب‌سایت"
                value={form.contactWebsiteUrl}
                onChange={(value) => update('contactWebsiteUrl', value)}
                placeholder="https://hiradbox2.ir"
                dir="ltr"
              />
            </div>
          </div>
        ) : null}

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


        <div className="card">
          <h2 className="card__title">جزئیات پیش‌فاکتور مشتری</h2>
          <p className="tiny">
            مبلغ نهایی همیشه همان مبلغ محاسبه‌شده است و تغییر نمی‌کند؛ این گزینه‌ها فقط مشخص می‌کنند کدام ردیف‌های هزینه روی پیش‌فاکتور مشتری چاپ شود.
            ردیف‌های صفرمبلغ نمایش داده نمی‌شوند. تحلیل کامل کارگاه همیشه جدا و مخفی می‌ماند.
          </p>
          <div className="grid grid--3">
            <CheckboxField
              label="نمایش جزئیات هزینه در پیش‌فاکتور مشتری"
              checked={form.invoiceDetailEnabled}
              onChange={(v) => update('invoiceDetailEnabled', v)}
              hint="اگر روشن باشد، ردیف‌های هزینه‌ی انتخاب‌شده پایین جدول پیش‌فاکتور چاپ می‌شود؛ اگر خاموش باشد فقط مبلغ نهایی چاپ می‌شود."
            />
            <CheckboxField
              label="مقوا"
              checked={form.invoiceShowBoard}
              onChange={(v) => update('invoiceShowBoard', v)}
            />
            <CheckboxField
              label="کاغذ روکش"
              checked={form.invoiceShowCoverPaper}
              onChange={(v) => update('invoiceShowCoverPaper', v)}
            />
            <CheckboxField
              label="سلفون"
              checked={form.invoiceShowCellophane}
              onChange={(v) => update('invoiceShowCellophane', v)}
            />
            <CheckboxField
              label="پرت کاغذ و سلفون"
              checked={form.invoiceShowCoverWaste}
              onChange={(v) => update('invoiceShowCoverWaste', v)}
            />
            <CheckboxField
              label="خدمات و اجرت دستی"
              checked={form.invoiceShowServices}
              onChange={(v) => update('invoiceShowServices', v)}
            />
            <CheckboxField
              label="چاپ چهاررنگ (تیراژی)"
              checked={form.invoiceShowFourColorPrint}
              onChange={(v) => update('invoiceShowFourColorPrint', v)}
            />
            <CheckboxField
              label="چهار زینک چاپ"
              checked={form.invoiceShowZinc}
              onChange={(v) => update('invoiceShowZinc', v)}
            />
            <CheckboxField
              label="چاپ UV (تیراژی)"
              checked={form.invoiceShowUvProduction}
              onChange={(v) => update('invoiceShowUvProduction', v)}
            />
            <CheckboxField
              label="شابلون UV"
              checked={form.invoiceShowUvStencil}
              onChange={(v) => update('invoiceShowUvStencil', v)}
            />
            <CheckboxField
              label="فیلم UV (مبلغ دستی سفارش)"
              checked={form.invoiceShowUvFilm}
              onChange={(v) => update('invoiceShowUvFilm', v)}
            />
            <CheckboxField
              label="چاپ/سلفون دستی اضافی"
              checked={form.invoiceShowManualPrint}
              onChange={(v) => update('invoiceShowManualPrint', v)}
            />
            <CheckboxField
              label="قالب"
              checked={form.invoiceShowMold}
              onChange={(v) => update('invoiceShowMold', v)}
            />
            <CheckboxField
              label="متعلقات دستی"
              checked={form.invoiceShowAccessories}
              onChange={(v) => update('invoiceShowAccessories', v)}
            />
            <CheckboxField
              label="سایر هزینه‌ها"
              checked={form.invoiceShowOther}
              onChange={(v) => update('invoiceShowOther', v)}
            />
            <CheckboxField
              label="سود (درصدی)"
              checked={form.invoiceShowProfit}
              onChange={(v) => update('invoiceShowProfit', v)}
            />
            <CheckboxField
              label="تخفیف"
              checked={form.invoiceShowDiscount}
              onChange={(v) => update('invoiceShowDiscount', v)}
            />
            <CheckboxField
              label="مالیات"
              checked={form.invoiceShowTax}
              onChange={(v) => update('invoiceShowTax', v)}
            />
          </div>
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
