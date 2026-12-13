import { useRef, useState } from 'react';
import type { BoardRate, CoverRate, OfflineSettings } from '../lib/types';
import { formatNumber } from '../../engine/jalali';
import { Alert, Card, CheckboxField, NumberField, SelectField, TextField } from '../components/fields';
import { exportSettingsFile, importSettingsFile } from '../lib/storage';

/**
 * پنل مدیریت محلی (بدون رمز).
 *
 * فقط تنظیمات ماندگار را تغییر می‌دهد: نرخ‌ها، ثابت‌های فرمول، پیش‌فرض‌های
 * مالی، تنظیمات چاپ و اطلاعات مجموعه. هیچ داده سفارش/مشتری/تاریخچه‌ای اینجا
 * نیست. دانلود و بارگذاری فایل‌ها هم کاملاً محلی است (Blob + input file).
 */
export function AdminPage({
  settings,
  onChange,
  onReset,
  lockedNote,
}: {
  settings: OfflineSettings;
  onChange: (next: OfflineSettings) => void;
  onReset: () => void;
  lockedNote?: string;
}) {
  const [savedFlag, setSavedFlag] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const flash = (text: string) => {
    setSavedFlag(text);
    window.setTimeout(() => setSavedFlag(null), 1800);
  };

  const patch = (partial: Partial<OfflineSettings>) => {
    onChange({ ...settings, ...partial });
    flash('ذخیره شد.');
  };

  const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const patchBoard = (id: string, partial: Partial<BoardRate>) => {
    patch({ boardRates: settings.boardRates.map((rate) => (rate.id === id ? { ...rate, ...partial } : rate)) });
  };

  const patchCover = (id: string, partial: Partial<CoverRate>) => {
    patch({ coverRates: settings.coverRates.map((rate) => (rate.id === id ? { ...rate, ...partial } : rate)) });
  };

  const addBoard = () => {
    const rate: BoardRate = {
      id: newId('board'),
      title: '',
      sheetWidthMm: 0,
      sheetLengthMm: 0,
      thicknessMm: 0,
      sheetWeightKg: 0,
      pricePerKgToman: 0,
      active: true,
      note: '',
      updatedAt: new Date().toISOString(),
    };
    patch({ boardRates: [...settings.boardRates, rate], defaultBoardRateId: settings.defaultBoardRateId ?? rate.id });
  };

  const addCover = () => {
    const rate: CoverRate = {
      id: newId('cover'),
      title: '',
      sheetWidthMm: 0,
      sheetLengthMm: 0,
      pricePerSheetToman: 0,
      active: true,
      note: '',
      updatedAt: new Date().toISOString(),
    };
    patch({ coverRates: [...settings.coverRates, rate], defaultCoverRateId: settings.defaultCoverRateId ?? rate.id });
  };

  const removeBoard = (rate: BoardRate) => {
    if (!window.confirm(`مقوای «${rate.title || 'بدون نام'}» حذف شود؟ این کار قابل بازگشت نیست.`)) return;
    patch({
      boardRates: settings.boardRates.filter((item) => item.id !== rate.id),
      defaultBoardRateId: settings.defaultBoardRateId === rate.id ? null : settings.defaultBoardRateId,
    });
  };

  const removeCover = (rate: CoverRate) => {
    if (!window.confirm(`روکش «${rate.title || 'بدون نام'}» حذف شود؟ این کار قابل بازگشت نیست.`)) return;
    patch({
      coverRates: settings.coverRates.filter((item) => item.id !== rate.id),
      defaultCoverRateId: settings.defaultCoverRateId === rate.id ? null : settings.defaultCoverRateId,
    });
  };

  /** دانلود فایل تنظیمات — هیچ درخواست شبکه‌ای در کار نیست. */
  const downloadSettings = () => {
    const json = exportSettingsFile(settings);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hiradbox-settings-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    flash('فایل تنظیمات آماده دانلود شد.');
  };

  const handleFile = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setImportMessage({ kind: 'error', text: 'حجم فایل بیش از حد مجاز است (حداکثر ۲ مگابایت).' });
      return;
    }
    const text = await file.text();
    const result = importSettingsFile(text);
    if (!result.ok) {
      setImportMessage({ kind: 'error', text: result.error });
      return;
    }
    onChange(result.settings);
    setImportMessage({ kind: 'ok', text: 'تنظیمات با موفقیت بارگذاری شد.' });
  };

  return (
    <>
      {savedFlag ? <Alert kind="ok">{savedFlag}</Alert> : null}

      <Alert kind="info" title="این پنل رمز ندارد.">
        دسترسی به آن فقط از روی همین دستگاه است. اطلاعات محاسبه‌ها، مشتریان و نتایج اینجا ذخیره نمی‌شود؛ فقط
        تنظیمات و نرخ‌ها روی همین دستگاه می‌مانند.
      </Alert>

      {lockedNote ? (
        <Alert kind="warn" title="پنل مدیریت در حالت نمایش است:">
          {lockedNote}
        </Alert>
      ) : null}

      <Card title="ثابت‌های فرمول" hint="این اعداد در محاسبه ابعاد گسترده استفاده می‌شوند.">
        <div className="grid">
          <NumberField
            label="دورریز مقوا (B)"
            suffix="mm"
            value={settings.formula.boardTrimMm}
            onChange={(value) => patch({ formula: { ...settings.formula, boardTrimMm: value === '' ? 0 : value } })}
            disabled={Boolean(lockedNote)}
          />
          <NumberField
            label="آزادتر بودن درب (C)"
            suffix="mm"
            value={settings.formula.lidClearanceMm}
            onChange={(value) => patch({ formula: { ...settings.formula, lidClearanceMm: value === '' ? 0 : value } })}
            disabled={Boolean(lockedNote)}
          />
          <NumberField
            label="لب‌برگردان روکش (R)"
            suffix="mm"
            value={settings.formula.coverTurnInMm}
            onChange={(value) => patch({ formula: { ...settings.formula, coverTurnInMm: value === '' ? 0 : value } })}
            disabled={Boolean(lockedNote)}
          />
        </div>
      </Card>

      <Card title="مقوا" hint="عرض و طول ورق، ضخامت، وزن هر ورق و قیمت هر کیلوگرم">
        {settings.boardRates.length === 0 ? (
          <p className="tiny muted" style={{ margin: '0 0 0.6rem' }}>
            هنوز هیچ مقوایی ثبت نشده است. با دکمه «افزودن مقوا» مشخصات مقوای خود را وارد کنید.
          </p>
        ) : null}
        {settings.boardRates.map((rate, index) => (
          <div className="rate-item" key={rate.id}>
            <div className="rate-item__head">
              <strong>{rate.title || `مقوای ${index + 1}`}</strong>
              <span className={`badge ${rate.active ? 'badge--on' : 'badge--off'}`}>{rate.active ? 'فعال' : 'غیرفعال'}</span>
            </div>
            <div className="grid">
              <TextField label="نام" value={rate.title} onChange={(title) => patchBoard(rate.id, { title })} disabled={Boolean(lockedNote)} />
              <NumberField label="عرض ورق کامل" suffix="mm" value={rate.sheetWidthMm} onChange={(v) => patchBoard(rate.id, { sheetWidthMm: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <NumberField label="طول ورق کامل" suffix="mm" value={rate.sheetLengthMm} onChange={(v) => patchBoard(rate.id, { sheetLengthMm: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <NumberField label="ضخامت" suffix="mm" value={rate.thicknessMm} onChange={(v) => patchBoard(rate.id, { thicknessMm: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <NumberField label="وزن هر ورق" suffix="kg" value={rate.sheetWeightKg} onChange={(v) => patchBoard(rate.id, { sheetWeightKg: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <NumberField label="قیمت هر کیلوگرم" suffix="تومان" value={rate.pricePerKgToman} onChange={(v) => patchBoard(rate.id, { pricePerKgToman: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <TextField label="یادداشت (اختیاری)" value={rate.note} onChange={(note) => patchBoard(rate.id, { note })} disabled={Boolean(lockedNote)} />
              <CheckboxField label="فعال" checked={rate.active} onChange={(active) => patchBoard(rate.id, { active })} />
            </div>
            <div className="row" style={{ marginTop: '0.5rem', alignItems: 'center' }}>
              <span className="tiny muted">
                {rate.pricePerKgToman > 0 && rate.sheetWeightKg > 0
                  ? `قیمت هر ورق: ${formatNumber(rate.pricePerKgToman * rate.sheetWeightKg)} تومان`
                  : 'قیمت هر ورق: پس از ثبت قیمت و وزن محاسبه می‌شود.'}
              </span>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => removeBoard(rate)} title="حذف این مقوا" disabled={Boolean(lockedNote)}>
                حذف مقوا
              </button>
            </div>
          </div>
        ))}
        <div className="row" style={{ marginTop: '0.6rem' }}>
          <button type="button" className="btn" onClick={addBoard} disabled={Boolean(lockedNote)}>
            + افزودن مقوا
          </button>
        </div>
      </Card>

      <Card title="روکش" hint="ابعاد شیت و قیمت هر شیت">
        {settings.coverRates.length === 0 ? (
          <p className="tiny muted" style={{ margin: '0 0 0.6rem' }}>
            هنوز هیچ روکشی ثبت نشده است. با دکمه «افزودن روکش» مشخصات روکش خود را وارد کنید.
          </p>
        ) : null}
        {settings.coverRates.map((rate, index) => (
          <div className="rate-item" key={rate.id}>
            <div className="rate-item__head">
              <strong>{rate.title || `روکش ${index + 1}`}</strong>
              <span className={`badge ${rate.active ? 'badge--on' : 'badge--off'}`}>{rate.active ? 'فعال' : 'غیرفعال'}</span>
            </div>
            <div className="grid">
              <TextField label="نام" value={rate.title} onChange={(title) => patchCover(rate.id, { title })} disabled={Boolean(lockedNote)} />
              <NumberField label="عرض شیت" suffix="mm" value={rate.sheetWidthMm} onChange={(v) => patchCover(rate.id, { sheetWidthMm: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <NumberField label="طول شیت" suffix="mm" value={rate.sheetLengthMm} onChange={(v) => patchCover(rate.id, { sheetLengthMm: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <NumberField label="قیمت هر شیت" suffix="تومان" value={rate.pricePerSheetToman} onChange={(v) => patchCover(rate.id, { pricePerSheetToman: v === '' ? 0 : v })} disabled={Boolean(lockedNote)} />
              <TextField label="یادداشت (اختیاری)" value={rate.note} onChange={(note) => patchCover(rate.id, { note })} disabled={Boolean(lockedNote)} />
              <CheckboxField label="فعال" checked={rate.active} onChange={(active) => patchCover(rate.id, { active })} />
            </div>
            <div className="row" style={{ marginTop: '0.5rem' }}>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => removeCover(rate)} title="حذف این روکش" disabled={Boolean(lockedNote)}>
                حذف روکش
              </button>
            </div>
          </div>
        ))}
        <div className="row" style={{ marginTop: '0.6rem' }}>
          <button type="button" className="btn" onClick={addCover} disabled={Boolean(lockedNote)}>
            + افزودن روکش
          </button>
        </div>
      </Card>

      <Card title="پیش‌فرض‌های محاسبه">
        <div className="grid">
          <NumberField
            label="درصد ضایعات روکش پیش‌فرض"
            suffix="٪"
            value={settings.defaultWastePercent}
            onChange={(value) => patch({ defaultWastePercent: value === '' ? 0 : value })}
            disabled={Boolean(lockedNote)}
          />
          <NumberField
            label="درصد سود پیش‌فرض"
            suffix="٪"
            value={settings.defaultProfitPercent}
            onChange={(value) => patch({ defaultProfitPercent: value === '' ? 0 : value })}
            disabled={Boolean(lockedNote)}
          />
          <NumberField
            label="درصد مالیات پیش‌فرض"
            suffix="٪"
            value={settings.defaultTaxPercent}
            onChange={(value) => patch({ defaultTaxPercent: value === '' ? 0 : value })}
            disabled={Boolean(lockedNote)}
          />
          <CheckboxField
            label="مالیات به‌صورت پیش‌فرض فعال باشد"
            checked={settings.defaultTaxEnabled}
            onChange={(defaultTaxEnabled) => patch({ defaultTaxEnabled })}
          />
          <SelectField
            label="مقوای پیش‌فرض فرم"
            value={settings.defaultBoardRateId ?? ''}
            onChange={(value) => patch({ defaultBoardRateId: value || null })}
            options={settings.boardRates.map((rate) => ({ value: rate.id, label: rate.title || 'بدون نام' }))}
          />
          <SelectField
            label="روکش پیش‌فرض فرم"
            value={settings.defaultCoverRateId ?? ''}
            onChange={(value) => patch({ defaultCoverRateId: value || null })}
            options={settings.coverRates.map((rate) => ({ value: rate.id, label: rate.title || 'بدون نام' }))}
          />
        </div>
      </Card>

      <Card title="تنظیمات چاپ" hint="این گزینه‌ها فقط نمایش خروجی‌ها را کنترل می‌کنند.">
        <div className="grid grid--2">
          <CheckboxField label="نمایش قیمت هر عدد در پیش‌فاکتور" checked={settings.print.showUnitPrice} onChange={(showUnitPrice) => patch({ print: { ...settings.print, showUnitPrice } })} />
          <CheckboxField label="نمایش ابعاد گسترده" checked={settings.print.showDimensions} onChange={(showDimensions) => patch({ print: { ...settings.print, showDimensions } })} />
          <CheckboxField label="نمایش ریز هزینه‌ها" checked={settings.print.showBreakdown} onChange={(showBreakdown) => patch({ print: { ...settings.print, showBreakdown } })} />
        </div>
        <div className="grid" style={{ marginTop: '0.6rem' }}>
          <TextField label="توضیح پایین برگه چاپ (اختیاری)" value={settings.print.footerNote} onChange={(footerNote) => patch({ print: { ...settings.print, footerNote } })} />
        </div>
      </Card>

      <Card title="اطلاعات مجموعه" hint="اختیاری؛ فقط در سربرگ خروجی‌ها استفاده می‌شود و در مجوز نرم‌افزار نقشی ندارد.">
        <div className="grid grid--2">
          <TextField label="نام مجموعه" value={settings.company.name} onChange={(name) => patch({ company: { ...settings.company, name } })} />
          <TextField label="تلفن" value={settings.company.phone} onChange={(phone) => patch({ company: { ...settings.company, phone } })} dir="ltr" />
          <TextField label="آدرس" value={settings.company.address} onChange={(address) => patch({ company: { ...settings.company, address } })} />
          <TextField label="شناسه ملی" value={settings.company.nationalId} onChange={(nationalId) => patch({ company: { ...settings.company, nationalId } })} dir="ltr" />
        </div>
      </Card>

      <Card title="تنظیمات عمومی برنامه">
        <div className="grid">
          <TextField label="عنوان برنامه" value={settings.appTitle} onChange={(appTitle) => patch({ appTitle })} />
          <TextField label="یادداشت صفحه محاسبه" value={settings.calculatorNote} onChange={(calculatorNote) => patch({ calculatorNote })} />
        </div>
      </Card>

      <Card title="پشتیبان‌گیری و انتقال تنظیمات" hint="فقط نرخ‌ها و تنظیمات محاسبه؛ هیچ داده مجوز، مشتری یا نتیجه‌ای در این فایل نیست.">
        <div className="row">
          <button type="button" className="btn" onClick={downloadSettings}>
            خروجی فایل تنظیمات (JSON)
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            ورود تنظیمات از فایل
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void handleFile(file);
            }}
          />
        </div>
        {importMessage ? (
          <div style={{ marginTop: '0.6rem' }}>
            <Alert kind={importMessage.kind === 'ok' ? 'ok' : 'error'}>{importMessage.text}</Alert>
          </div>
        ) : null}
        <p className="tiny muted" style={{ marginBottom: 0 }}>
          برای بازیابی، ابتدا از تنظیمات فعلی خروجی بگیرید؛ سپس فایل پشتیبان را وارد کنید. مجوز دستگاه با ورود تنظیمات
          تغییر نمی‌کند.
        </p>
      </Card>

      <Card title="بازنشانی" hint="همه نرخ‌ها و تنظیمات به حالت نصب تازه برمی‌گردند (فهرست خالی).">
        {!confirmReset ? (
          <button type="button" className="btn btn--danger" onClick={() => setConfirmReset(true)}>
            بازگرداندن تنظیمات به حالت اولیه
          </button>
        ) : (
          <div className="row">
            <span className="tiny">
              مطمئن هستید؟ همه نرخ‌ها، مقوا و روکش حذف می‌شوند. مجوز دستگاه و دوره آزمایشی دست نمی‌خورند.
            </span>
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => {
                setConfirmReset(false);
                onReset();
                flash('تنظیمات به حالت اولیه برگشت.');
              }}
            >
              بله، بازنشانی کن
            </button>
            <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
              انصراف
            </button>
          </div>
        )}
      </Card>
    </>
  );
}
