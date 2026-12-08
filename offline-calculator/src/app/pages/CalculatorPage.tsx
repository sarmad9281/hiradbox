import { useMemo, useState } from 'react';
import type { CalculatorForm, OfflineSettings } from '../lib/types';
import { DEFAULT_FORM } from '../lib/types';
import { calculate, type CalculationOutcome } from '../lib/calculate';
import { formatNumber, formatPercent, formatToman } from '../../engine/jalali';
import {
  Alert,
  Card,
  CheckboxField,
  NumberField,
  SelectField,
} from '../components/fields';
import { SheetLegend, SheetMap } from '../components/SheetMap';
import { COVER_KIND_LABELS } from '../lib/labels';
import { hasStarterRates } from '../lib/storage';

/**
 * صفحه محاسبه‌گر.
 *
 * تمام محاسبه در حافظه انجام می‌شود؛ هیچ داده‌ای از سفارش/مشتری/نتیجه ذخیره
 * نمی‌شود و هیچ درخواست شبکه‌ای وجود ندارد.
 */
export function CalculatorPage({ settings }: { settings: OfflineSettings }) {
  const [form, setForm] = useState<CalculatorForm>(() => DEFAULT_FORM(settings));
  const [outcome, setOutcome] = useState<CalculationOutcome | null>(null);
  const [touched, setTouched] = useState(false);
  const usingStarterRates = useMemo(() => hasStarterRates(settings), [settings]);

  const boardOptions = useMemo(
    () =>
      settings.boardRates
        .filter((rate) => rate.active)
        .map((rate) => ({
          value: rate.id,
          label: `${rate.title} — ${formatNumber(rate.sheetWidthMm)}×${formatNumber(rate.sheetLengthMm)}`,
        })),
    [settings.boardRates],
  );

  const coverOptions = useMemo(
    () =>
      settings.coverRates
        .filter((rate) => rate.active)
        .map((rate) => ({
          value: rate.id,
          label: `${rate.title} (${COVER_KIND_LABELS[rate.kind]}) — ${formatNumber(rate.sheetWidthMm)}×${formatNumber(rate.sheetLengthMm)}`,
        })),
    [settings.coverRates],
  );

  const update = <K extends keyof CalculatorForm>(key: K, value: CalculatorForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const run = () => {
    setTouched(true);
    setOutcome(calculate(form, settings));
  };

  const reset = () => {
    setForm(DEFAULT_FORM(settings));
    setOutcome(null);
    setTouched(false);
  };

  const errors = outcome?.fieldErrors ?? {};
  const result = outcome?.result ?? null;
  const board = outcome?.board ?? null;
  const cover = outcome?.cover ?? null;

  return (
    <div className="layout">
      <div>
        <Card title="ورودی‌های جعبه" hint="فقط جعبه دوتکه معمولی — ابعاد داخلی به میلی‌متر">
          <div className="grid">
            <NumberField
              label="عرض داخلی جعبه"
              suffix="mm"
              value={form.widthMm}
              onChange={(value) => update('widthMm', value)}
              error={touched ? errors.widthMm : undefined}
            />
            <NumberField
              label="طول داخلی جعبه"
              suffix="mm"
              value={form.lengthMm}
              onChange={(value) => update('lengthMm', value)}
              error={touched ? errors.lengthMm : undefined}
            />
            <NumberField
              label="ارتفاع کفی"
              suffix="mm"
              value={form.baseHeightMm}
              onChange={(value) => update('baseHeightMm', value)}
              error={touched ? errors.baseHeightMm : undefined}
            />
            <NumberField
              label="ارتفاع درب"
              suffix="mm"
              value={form.lidHeightMm}
              onChange={(value) => update('lidHeightMm', value)}
              error={touched ? errors.lidHeightMm : undefined}
            />
            <NumberField
              label="تعداد جعبه"
              suffix="عدد"
              value={form.quantity}
              onChange={(value) => update('quantity', value)}
              error={touched ? errors.quantity : undefined}
            />
          </div>
        </Card>

        {usingStarterRates ? (
          <div style={{ marginBottom: '0.9rem' }}>
            <Alert kind="warn" title="نرخ‌های شروع فعال است:">
              قیمت‌های فعلی مقوا و روکش فقط برای شروع کار گذاشته شده‌اند. پیش از استفاده واقعی، نرخ‌های خود را در
              «پنل مدیریت» ثبت کنید؛ نتیجه محاسبه تا آن زمان تقریبی است.
            </Alert>
          </div>
        ) : null}

        <Card title="مقوا و روکش" hint="نرخ‌ها از پنل مدیریت خوانده می‌شوند">
          <div className="grid grid--2">
            <SelectField
              label="نوع مقوا"
              value={form.boardRateId}
              onChange={(value) => update('boardRateId', value)}
              options={boardOptions}
              error={touched ? errors.boardRateId : undefined}
            />
            <SelectField
              label="نوع روکش"
              value={form.coverRateId}
              onChange={(value) => update('coverRateId', value)}
              options={coverOptions}
              error={touched ? errors.coverRateId : undefined}
            />
            <NumberField
              label="درصد ضایعات"
              suffix="٪"
              value={form.wastePercent}
              onChange={(value) => update('wastePercent', value)}
              error={touched ? errors.wastePercent : undefined}
              hint={`پیش‌فرض پنل: ${formatPercent(settings.defaultWastePercent)}`}
            />
            <NumberField
              label="شیت اضافه روکش"
              suffix="شیت"
              value={form.extraCoverSheets}
              onChange={(value) => update('extraCoverSheets', value)}
              error={touched ? errors.extraCoverSheets : undefined}
            />
          </div>
        </Card>

        <Card title="هزینه‌های جانبی" hint="مبالغ به تومان؛ خالی یعنی صفر">
          <div className="grid">
            <NumberField
              label="خدمات و اجرت"
              suffix="تومان"
              value={form.servicesCostToman}
              onChange={(value) => update('servicesCostToman', value)}
              error={touched ? errors.servicesCostToman : undefined}
            />
            <NumberField
              label="چاپ و سلفون"
              suffix="تومان"
              value={form.printCostToman}
              onChange={(value) => update('printCostToman', value)}
              error={touched ? errors.printCostToman : undefined}
            />
            <NumberField
              label="متعلقات"
              suffix="تومان"
              value={form.accessoriesCostToman}
              onChange={(value) => update('accessoriesCostToman', value)}
              error={touched ? errors.accessoriesCostToman : undefined}
            />
            <NumberField
              label="سایر هزینه‌ها"
              suffix="تومان"
              value={form.otherCostToman}
              onChange={(value) => update('otherCostToman', value)}
              error={touched ? errors.otherCostToman : undefined}
            />
            <NumberField
              label="تخفیف"
              suffix="تومان"
              value={form.discountToman}
              onChange={(value) => update('discountToman', value)}
              error={touched ? errors.discountToman : undefined}
            />
            <NumberField
              label="درصد سود"
              suffix="٪"
              value={form.profitPercent}
              onChange={(value) => update('profitPercent', value)}
              error={touched ? errors.profitPercent : undefined}
            />
            <NumberField
              label="درصد مالیات"
              suffix="٪"
              value={form.taxPercent}
              onChange={(value) => update('taxPercent', value)}
              error={touched ? errors.taxPercent : undefined}
              disabled={!form.taxEnabled}
            />
            <CheckboxField
              label="اعمال مالیات"
              checked={form.taxEnabled}
              onChange={(checked) => update('taxEnabled', checked)}
            />
          </div>
        </Card>

        <div className="row">
          <button type="button" className="btn btn--primary" onClick={run}>
            محاسبه
          </button>
          <button type="button" className="btn btn--ghost" onClick={reset}>
            پاک کردن فرم
          </button>
          <span className="tiny muted">{settings.calculatorNote}</span>
        </div>

        {touched && outcome && Object.keys(errors).length > 0 ? (
          <div style={{ marginTop: '0.9rem' }}>
            <Alert kind="error" title="فرم کامل نیست:">
              <ul>
                {Object.entries(errors).map(([field, message]) => (
                  <li key={field}>{message}</li>
                ))}
              </ul>
            </Alert>
          </div>
        ) : null}
      </div>

      <aside className="aside">
        {!result ? (
          <Card title="نتیجه محاسبه">
            <p className="tiny muted" style={{ margin: 0 }}>
              پس از تکمیل ابعاد، نوع مقوا و روکش و تعداد جعبه، دکمه «محاسبه» را بزنید.
            </p>
          </Card>
        ) : (
          <>
            {!result.ok ? (
              <Alert kind="error" title="محاسبه ممکن نیست:">
                <ul>
                  {result.errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}

            <Card title="جمع نهایی">
              <div className="total">
                <span>مبلغ نهایی</span>
                <span className="total__value">{formatToman(result.totals.finalTotalToman)}</span>
              </div>
              <div className="line">
                <span>قیمت هر جعبه</span>
                <span className="line__value">{formatToman(result.totals.unitPriceToman)}</span>
              </div>
              <div className="line">
                <span>معادل ریالی</span>
                <span className="line__value">{formatNumber(result.totals.finalTotalRial)} ریال</span>
              </div>
              <p className="tiny muted" style={{ marginBottom: 0 }}>
                {board?.title ?? '—'} + {cover?.title ?? '—'} — محاسبه فقط در حافظه انجام شد و ذخیره نشد.
              </p>
            </Card>

            <Card title="ابعاد گسترده">
              <dl className="kv">
                <dt>مقوای کفی</dt>
                <dd>
                  {formatNumber(result.dimensions.board.baseWidthMm)}×{formatNumber(result.dimensions.board.baseLengthMm)}
                </dd>
                <dt>مقوای درب</dt>
                <dd>
                  {formatNumber(result.dimensions.board.lidWidthMm)}×{formatNumber(result.dimensions.board.lidLengthMm)}
                </dd>
                <dt>روکش کفی</dt>
                <dd>
                  {formatNumber(result.dimensions.cover.baseWidthMm)}×{formatNumber(result.dimensions.cover.baseLengthMm)}
                </dd>
                <dt>روکش درب</dt>
                <dd>
                  {formatNumber(result.dimensions.cover.lidWidthMm)}×{formatNumber(result.dimensions.cover.lidLengthMm)}
                </dd>
                <dt>ورق مقوا</dt>
                <dd>{formatNumber(result.quantities.boardSheets)}</dd>
                <dt>شیت روکش</dt>
                <dd>{formatNumber(result.quantities.coverSheets)}</dd>
              </dl>
            </Card>

            {result.chosenBoardPlan ? (
              <Card title="شیت‌بندی مقوا" hint={`چیدمان: ${result.chosenBoardPlan.label}`}>
                {result.chosenBoardPlan.layouts.map((layout, index) => (
                  <SheetMap
                    key={index}
                    layout={layout}
                    title={
                      result.chosenBoardPlan!.layouts.length > 1
                        ? index === 0
                          ? 'ورق کفی'
                          : 'ورق درب'
                        : 'ورق ترکیبی'
                    }
                  />
                ))}
                <SheetLegend />
              </Card>
            ) : null}

            {result.coverPlan.layouts.length > 0 ? (
              <Card
                title="شیت‌بندی روکش"
                hint={
                  result.coverPlan.pattern === 'combined'
                    ? 'ترکیبی روی یک شیت'
                    : 'شیت‌های جداگانه کفی و درب'
                }
              >
                {result.coverPlan.layouts.map((layout, index) => (
                  <SheetMap
                    key={index}
                    layout={layout}
                    title={
                      result.coverPlan.pattern === 'combined'
                        ? 'شیت روکش ترکیبی'
                        : index === 0
                          ? 'شیت روکش کفی'
                          : 'شیت روکش درب'
                    }
                  />
                ))}
                <SheetLegend />
              </Card>
            ) : null}

            <Card title="ریز هزینه‌ها">
              <div className="line">
                <span>مقوا</span>
                <span className="line__value">{formatToman(result.pricing.boardCostToman)}</span>
              </div>
              <div className="line">
                <span>روکش</span>
                <span className="line__value">{formatToman(result.pricing.coverCostToman)}</span>
              </div>
              <div className="line">
                <span>خدمات و اجرت</span>
                <span className="line__value">{formatToman(result.pricing.servicesCostToman)}</span>
              </div>
              <div className="line">
                <span>چاپ و سلفون</span>
                <span className="line__value">{formatToman(result.pricing.printCostToman)}</span>
              </div>
              <div className="line">
                <span>متعلقات</span>
                <span className="line__value">{formatToman(result.pricing.accessoriesCostToman)}</span>
              </div>
              <div className="line">
                <span>سایر</span>
                <span className="line__value">{formatToman(result.pricing.otherCostToman)}</span>
              </div>
              <div className="line line--strong">
                <span>جمع پایه</span>
                <span className="line__value">{formatToman(result.pricing.baseCostToman)}</span>
              </div>
              <div className="line">
                <span>سود</span>
                <span className="line__value">{formatToman(result.pricing.profitToman)}</span>
              </div>
              <div className="line">
                <span>تخفیف</span>
                <span className="line__value">− {formatToman(result.pricing.discountToman)}</span>
              </div>
              <div className="line">
                <span>مالیات</span>
                <span className="line__value">{formatToman(result.pricing.taxToman)}</span>
              </div>
            </Card>

            <div className="no-print row">
              <button type="button" className="btn" onClick={() => window.print()}>
                چاپ نتیجه
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
