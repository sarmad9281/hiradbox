import { useState } from 'react';
import type { BoardRate, CoverRate, OfflineSettings } from '../lib/types';
import { formatNumber } from '../../engine/jalali';
import {
  Alert,
  Card,
  CheckboxField,
  NumberField,
  SelectField,
  TextField,
} from '../components/fields';
import { COVER_KIND_OPTIONS } from '../lib/labels';

/**
 * پنل مدیریت نسخه اول: بدون رمز.
 *
 * فقط تنظیمات ماندگار را تغییر می‌دهد (نرخ‌ها، مشخصات مقوا/روکش، ثابت‌های فرمول،
 * درصد ضایعات، سود و مالیات، تنظیمات چاپ، اطلاعات مجوز، تنظیمات عمومی).
 * هیچ داده محاسبه/مشتری/تاریخچه‌ای در این پنل وجود ندارد.
 */
export function AdminPage({
  settings,
  onChange,
  onReset,
}: {
  settings: OfflineSettings;
  onChange: (next: OfflineSettings) => void;
  onReset: () => void;
}) {
  const [savedFlag, setSavedFlag] = useState<string | null>(null);

  const patch = (partial: Partial<OfflineSettings>) => {
    onChange({ ...settings, ...partial });
    setSavedFlag('ذخیره شد.');
    window.setTimeout(() => setSavedFlag(null), 1800);
  };

  const patchBoard = (id: string, partial: Partial<BoardRate>) => {
    patch({
      boardRates: settings.boardRates.map((rate) => (rate.id === id ? { ...rate, ...partial } : rate)),
    });
  };

  const patchCover = (id: string, partial: Partial<CoverRate>) => {
    patch({
      coverRates: settings.coverRates.map((rate) => (rate.id === id ? { ...rate, ...partial } : rate)),
    });
  };

  return (
    <>
      {savedFlag ? <Alert kind="ok">{savedFlag}</Alert> : null}

      <Alert kind="info" title="این پنل رمز ندارد.">
        دسترسی به آن فقط از روی همین دستگاه است. اطلاعات محاسبه‌ها، مشتریان و نتایج اینجا ذخیره نمی‌شود؛ فقط
        تنظیمات و نرخ‌ها روی همین دستگاه می‌مانند.
      </Alert>

      <Card title="ثابت‌های فرمول" hint="این اعداد در محاسبه ابعاد گسترده استفاده می‌شوند.">
        <div className="grid">
          <NumberField
            label="دورریز مقوا (BOARD_TRIM)"
            suffix="mm"
            value={settings.boardTrimMm}
            onChange={(value) => patch({ boardTrimMm: value === '' ? 0 : value })}
          />
          <NumberField
            label="آزادتر بودن درب (LID_CLEARANCE)"
            suffix="mm"
            value={settings.lidClearanceMm}
            onChange={(value) => patch({ lidClearanceMm: value === '' ? 0 : value })}
          />
          <NumberField
            label="لب‌برگردان روکش (COVER_TURN_IN)"
            suffix="mm"
            value={settings.coverTurnInMm}
            onChange={(value) => patch({ coverTurnInMm: value === '' ? 0 : value })}
          />
        </div>
      </Card>

      <Card title="مقوا" hint="قیمت هر کیلوگرم و وزن ورق استاندارد">
        {settings.boardRates.map((rate) => (
          <div className="rate-item" key={rate.id}>
            <div className="rate-item__head">
              <strong>{rate.title}</strong>
              <span className={`badge ${rate.active ? 'badge--on' : 'badge--off'}`}>
                {rate.active ? 'فعال' : 'غیرفعال'}
              </span>
            </div>
            <div className="grid">
              <TextField label="نام" value={rate.title} onChange={(title) => patchBoard(rate.id, { title })} />
              <SelectField
                label="ضخامت"
                value={String(rate.thicknessMm)}
                onChange={(value) => patchBoard(rate.id, { thicknessMm: value === '1.5' ? 1.5 : 2 })}
                options={[
                  { value: '2', label: '۲ میلی‌متر' },
                  { value: '1.5', label: '۱٫۵ میلی‌متر' },
                ]}
              />
              <NumberField
                label="عرض ورق"
                suffix="mm"
                value={rate.sheetWidthMm}
                onChange={(value) => patchBoard(rate.id, { sheetWidthMm: value === '' ? 0 : value })}
              />
              <NumberField
                label="طول ورق"
                suffix="mm"
                value={rate.sheetLengthMm}
                onChange={(value) => patchBoard(rate.id, { sheetLengthMm: value === '' ? 0 : value })}
              />
              <NumberField
                label="قیمت هر کیلوگرم"
                suffix="تومان"
                value={rate.pricePerKgToman}
                onChange={(value) => patchBoard(rate.id, { pricePerKgToman: value === '' ? 0 : value })}
              />
              <NumberField
                label="وزن یک ورق"
                suffix="kg"
                value={rate.sheetWeightKg}
                onChange={(value) => patchBoard(rate.id, { sheetWeightKg: value === '' ? 0 : value })}
              />
              <CheckboxField
                label="فعال"
                checked={rate.active}
                onChange={(active) => patchBoard(rate.id, { active })}
              />
            </div>
            <p className="tiny muted" style={{ margin: '0.4rem 0 0' }}>
              قیمت هر ورق: {formatNumber(Math.round(rate.pricePerKgToman * rate.sheetWeightKg))} تومان
            </p>
          </div>
        ))}
      </Card>

      <Card title="روکش" hint="قیمت هر شیت استاندارد">
        {settings.coverRates.map((rate) => (
          <div className="rate-item" key={rate.id}>
            <div className="rate-item__head">
              <strong>{rate.title}</strong>
              <span className={`badge ${rate.active ? 'badge--on' : 'badge--off'}`}>
                {rate.active ? 'فعال' : 'غیرفعال'}
              </span>
            </div>
            <div className="grid">
              <TextField label="نام" value={rate.title} onChange={(title) => patchCover(rate.id, { title })} />
              <SelectField
                label="نوع"
                value={rate.kind}
                onChange={(value) =>
                  patchCover(rate.id, {
                    kind: (['glossy', 'fantasy', 'printed', 'custom'] as const).includes(
                      value as CoverRate['kind'],
                    )
                      ? (value as CoverRate['kind'])
                      : 'custom',
                  })
                }
                options={COVER_KIND_OPTIONS}
              />
              <NumberField
                label="عرض شیت"
                suffix="mm"
                value={rate.sheetWidthMm}
                onChange={(value) => patchCover(rate.id, { sheetWidthMm: value === '' ? 0 : value })}
              />
              <NumberField
                label="طول شیت"
                suffix="mm"
                value={rate.sheetLengthMm}
                onChange={(value) => patchCover(rate.id, { sheetLengthMm: value === '' ? 0 : value })}
              />
              <NumberField
                label="قیمت هر شیت"
                suffix="تومان"
                value={rate.pricePerSheetToman}
                onChange={(value) => patchCover(rate.id, { pricePerSheetToman: value === '' ? 0 : value })}
              />
              <CheckboxField
                label="فعال"
                checked={rate.active}
                onChange={(active) => patchCover(rate.id, { active })}
              />
            </div>
          </div>
        ))}
      </Card>

      <Card title="پیش‌فرض‌های محاسبه">
        <div className="grid">
          <NumberField
            label="درصد ضایعات پیش‌فرض"
            suffix="٪"
            value={settings.defaultWastePercent}
            onChange={(value) => patch({ defaultWastePercent: value === '' ? 0 : value })}
          />
          <NumberField
            label="درصد سود پیش‌فرض"
            suffix="٪"
            value={settings.defaultProfitPercent}
            onChange={(value) => patch({ defaultProfitPercent: value === '' ? 0 : value })}
          />
          <NumberField
            label="درصد مالیات پیش‌فرض"
            suffix="٪"
            value={settings.defaultTaxPercent}
            onChange={(value) => patch({ defaultTaxPercent: value === '' ? 0 : value })}
          />
          <SelectField
            label="مقوای پیش‌فرض فرم"
            value={settings.defaultBoardRateId ?? ''}
            onChange={(value) => patch({ defaultBoardRateId: value || null })}
            options={settings.boardRates.map((rate) => ({ value: rate.id, label: rate.title }))}
          />
          <SelectField
            label="روکش پیش‌فرض فرم"
            value={settings.defaultCoverRateId ?? ''}
            onChange={(value) => patch({ defaultCoverRateId: value || null })}
            options={settings.coverRates.map((rate) => ({ value: rate.id, label: rate.title }))}
          />
        </div>
      </Card>

      <Card title="تنظیمات چاپ" hint="این گزینه‌ها فقط نمایش نتیجه چاپی را کنترل می‌کنند.">
        <div className="grid grid--2">
          <CheckboxField
            label="نمایش قیمت واحد"
            checked={settings.printShowUnitPrice}
            onChange={(printShowUnitPrice) => patch({ printShowUnitPrice })}
          />
          <CheckboxField
            label="نمایش ابعاد گسترده"
            checked={settings.printShowDimensions}
            onChange={(printShowDimensions) => patch({ printShowDimensions })}
          />
          <CheckboxField
            label="نمایش ریز هزینه‌ها"
            checked={settings.printShowBreakdown}
            onChange={(printShowBreakdown) => patch({ printShowBreakdown })}
          />
        </div>
        <div style={{ marginTop: '0.6rem' }}>
          <TextField
            label="توضیح پایین برگه چاپ"
            value={settings.printFooterNote}
            onChange={(printFooterNote) => patch({ printFooterNote })}
          />
        </div>
      </Card>

      <Card title="اطلاعات مجوز" hint="اختیاری؛ فقط در برگه چاپ استفاده می‌شود.">
        <div className="grid grid--2">
          <TextField label="نام شرکت" value={settings.companyName} onChange={(companyName) => patch({ companyName })} />
          <TextField
            label="تلفن"
            value={settings.companyPhone}
            dir="ltr"
            onChange={(companyPhone) => patch({ companyPhone })}
          />
          <TextField
            label="آدرس"
            value={settings.companyAddress}
            onChange={(companyAddress) => patch({ companyAddress })}
          />
          <TextField
            label="شناسه ملی"
            value={settings.companyNationalId}
            dir="ltr"
            onChange={(companyNationalId) => patch({ companyNationalId })}
          />
        </div>
      </Card>

      <Card title="تنظیمات عمومی برنامه">
        <div className="grid grid--2">
          <TextField label="عنوان برنامه" value={settings.appTitle} onChange={(appTitle) => patch({ appTitle })} />
          <TextField
            label="یادداشت صفحه محاسبه"
            value={settings.calculatorNote}
            onChange={(calculatorNote) => patch({ calculatorNote })}
          />
        </div>
        <div className="row" style={{ marginTop: '0.8rem' }}>
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => {
              if (window.confirm('همه تنظیمات و نرخ‌ها به مقادیر پیش‌فرض برگردند؟')) onReset();
            }}
          >
            بازگرداندن پیش‌فرض‌ها
          </button>
          <span className="tiny muted">آخرین ذخیره: {settings.updatedAt === new Date(0).toISOString() ? '—' : settings.updatedAt}</span>
        </div>
      </Card>
    </>
  );
}
