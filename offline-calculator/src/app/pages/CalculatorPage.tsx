import { useMemo, useRef, useState } from 'react';
import type { CalculatorForm, OfflineSettings } from '../lib/types';
import { DEFAULT_FORM } from '../lib/types';
import { calculate, type CalculationOutcome } from '../lib/calculate';
import { formatNumber, formatPercent, formatToman } from '../../engine/jalali';
import { Alert, Card, CheckboxField, NumberField, SelectField, TextField } from '../components/fields';
import { SheetLegend, SheetMap } from '../components/SheetMap';
import { RATE_MODE_OPTIONS } from '../lib/labels';
import { hasUsableRates } from '../lib/storage';
import { buildInvoice, buildWorkshopAnalysis } from '../lib/documents';
import { InvoiceView, WorkshopView } from '../components/Documents';

/**
 * صفحه محاسبه‌گر.
 *
 * همه چیز در حافظه است: نام مشتری، توضیحات، اعداد سفارش و نتیجه هیچ‌جا ذخیره
 * نمی‌شوند. دو خروجی مستقل دارد: پیش‌فاکتور مشتری و تحلیل کارگاه.
 */
export function CalculatorPage({ settings }: { settings: OfflineSettings }) {
  const [form, setForm] = useState<CalculatorForm>(() => DEFAULT_FORM(settings));
  const [outcome, setOutcome] = useState<CalculationOutcome | null>(null);
  const [touched, setTouched] = useState(false);
  const [doc, setDoc] = useState<'invoice' | 'workshop' | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const noRates = useMemo(() => !hasUsableRates(settings), [settings]);

  const boardOptions = useMemo(
    () =>
      settings.boardRates
        .filter((rate) => rate.active)
        .map((rate) => ({
          value: rate.id,
          label: `${rate.title || 'بدون نام'} — ${formatNumber(rate.sheetWidthMm)}×${formatNumber(rate.sheetLengthMm)}`,
        })),
    [settings.boardRates],
  );

  const coverOptions = useMemo(
    () =>
      settings.coverRates
        .filter((rate) => rate.active)
        .map((rate) => ({
          value: rate.id,
          label: `${rate.title || 'بدون نام'} — ${formatNumber(rate.sheetWidthMm)}×${formatNumber(rate.sheetLengthMm)}`,
        })),
    [settings.coverRates],
  );

  const update = <K extends keyof CalculatorForm>(key: K, value: CalculatorForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const run = () => {
    setTouched(true);
    setOutcome(calculate(form, settings));
    setDoc(null);
  };

  const reset = () => {
    setForm(DEFAULT_FORM(settings));
    setOutcome(null);
    setTouched(false);
    setDoc(null);
  };

  const errors = outcome?.fieldErrors ?? {};
  const result = outcome?.result ?? null;
  const board = result?.chosenBoardPlan ?? null;

  const invoice = result?.ok ? buildInvoice({ form, outcome: { result }, settings }) : null;
  const workshop = result?.ok ? buildWorkshopAnalysis({ form, outcome: { result }, settings }) : null;

  // پیش‌نمایش سند ساخته می‌شود تا کاربر ببیند دقیقاً چه چیزی چاپ می‌شود
  const openDoc = (which: 'invoice' | 'workshop') => setDoc(which);
  const printDoc = () => window.print();

  return (
    <div className={`layout ${doc ? `print-mode print-mode--${doc}` : ''}`}>
      {doc ? (
        <div className="doc-preview" ref={previewRef} role="dialog" aria-modal="true" aria-label="پیش‌نمایش چاپ">
          <div className="doc-preview__bar no-print">
            <strong>{doc === 'invoice' ? 'پیش‌نمایش پیش‌فاکتور مشتری' : 'پیش‌نمایش تحلیل کارگاه'}</strong>
            <div className="row" style={{ margin: 0 }}>
              <button type="button" className="btn btn--primary" onClick={printDoc}>
                چاپ / ذخیره PDF
              </button>
              <button type="button" className="btn" onClick={() => setDoc(null)}>
                بستن
              </button>
            </div>
          </div>
          <div className="doc-preview__page">
            {doc === 'invoice' && invoice ? <InvoiceView data={invoice} /> : null}
            {doc === 'workshop' && workshop ? <WorkshopView data={workshop} /> : null}
          </div>
        </div>
      ) : null}
      <div className="no-print">
        {noRates ? (
          <div style={{ marginBottom: '0.9rem' }}>
            <Alert kind="warn" title="نرخ معتبر موجود نیست:">
              ابتدا مشخصات مقوا و روکش را در پنل مدیریت ثبت کنید.
            </Alert>
          </div>
        ) : null}

        <Card title="مشخصات سفارش" hint="این اطلاعات فقط در حافظه می‌ماند و ذخیره نمی‌شود.">
          <div className="grid grid--2">
            <TextField
              label="نام مشتری (اختیاری — ذخیره نمی‌شود)"
              value={form.customerName}
              onChange={(value) => update('customerName', value)}
              placeholder="مثلاً: فروشگاه نمونه"
            />
            <TextField
              label="توضیحات (اختیاری — ذخیره نمی‌شود)"
              value={form.notes}
              onChange={(value) => update('notes', value)}
              placeholder="مثلاً: تحویل تا پایان هفته"
            />
          </div>
        </Card>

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
              label="درصد ضایعات روکش"
              suffix="٪"
              value={form.wastePercent}
              onChange={(value) => update('wastePercent', value)}
              error={touched ? errors.wastePercent : undefined}
              hint={`پیش‌فرض پنل: ${formatPercent(settings.defaultWastePercent)}`}
            />
          </div>
        </Card>

        <Card title="چاپ و سلفون" hint="هر کدام می‌تواند «هر شیت» یا «کل سفارش» باشد">
          <div className="grid grid--2">
            <SelectField
              label="روش نرخ چاپ"
              value={form.printMode}
              onChange={(value) => update('printMode', value === 'per-sheet' ? 'per-sheet' : 'total')}
              options={RATE_MODE_OPTIONS}
            />
            <NumberField
              label="نرخ چاپ"
              suffix={form.printMode === 'per-sheet' ? 'تومان / شیت' : 'تومان'}
              value={form.printRateToman}
              onChange={(value) => update('printRateToman', value)}
              error={touched ? errors.printRateToman : undefined}
            />
            <SelectField
              label="روش نرخ سلفون"
              value={form.serlonMode}
              onChange={(value) => update('serlonMode', value === 'per-sheet' ? 'per-sheet' : 'total')}
              options={RATE_MODE_OPTIONS}
            />
            <NumberField
              label="نرخ سلفون"
              suffix={form.serlonMode === 'per-sheet' ? 'تومان / شیت' : 'تومان'}
              value={form.serlonRateToman}
              onChange={(value) => update('serlonRateToman', value)}
              error={touched ? errors.serlonRateToman : undefined}
            />
          </div>
        </Card>

        <Card title="سایر هزینه‌ها" hint="همه به‌صورت مبلغ کل سفارش؛ خالی یعنی صفر">
          <div className="grid">
            <NumberField label="اجرت" suffix="تومان" value={form.servicesCostToman} onChange={(v) => update('servicesCostToman', v)} error={touched ? errors.servicesCostToman : undefined} />
            <NumberField label="قالب" suffix="تومان" value={form.dieCostToman} onChange={(v) => update('dieCostToman', v)} error={touched ? errors.dieCostToman : undefined} />
            <NumberField label="کلیشه" suffix="تومان" value={form.clicheCostToman} onChange={(v) => update('clicheCostToman', v)} error={touched ? errors.clicheCostToman : undefined} />
            <NumberField label="طلاکوب" suffix="تومان" value={form.foilCostToman} onChange={(v) => update('foilCostToman', v)} error={touched ? errors.foilCostToman : undefined} />
            <NumberField label="متعلقات" suffix="تومان" value={form.accessoriesCostToman} onChange={(v) => update('accessoriesCostToman', v)} error={touched ? errors.accessoriesCostToman : undefined} />
            <NumberField label="حمل" suffix="تومان" value={form.shippingCostToman} onChange={(v) => update('shippingCostToman', v)} error={touched ? errors.shippingCostToman : undefined} />
            <NumberField label="سایر هزینه‌ها" suffix="تومان" value={form.otherCostToman} onChange={(v) => update('otherCostToman', v)} error={touched ? errors.otherCostToman : undefined} />
          </div>
        </Card>

        <Card title="سود و مالیات" hint="هر دو در هر محاسبه قابل تغییرند و روی تنظیمات پنل اثری ندارند.">
          <div className="grid grid--2">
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
          <button type="button" className="btn btn--primary" onClick={run} disabled={noRates}>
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

      {outcome ? (
        <aside className="aside print-area">
          {!result ? null : !result.ok ? (
            <Alert kind="error" title="محاسبه ممکن نیست:">
              <ul>
                {result.errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </Alert>
          ) : (
            <>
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
                  محاسبه فقط در حافظه انجام شد و ذخیره نشد.
                </p>
              </Card>

              <Card title="دو خروجی مستقل" hint="هر خروجی جداگانه چاپ می‌شود؛ داده داخلی در پیش‌فاکتور مشتری نمی‌آید.">
                <div className="row">
                  <button type="button" className="btn btn--primary" onClick={() => openDoc('invoice')}>
                    پیش‌نمایش پیش‌فاکتور مشتری
                  </button>
                  <button type="button" className="btn" onClick={() => openDoc('workshop')}>
                    پیش‌نمایش تحلیل کارگاه
                  </button>
                </div>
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
                  <dt>وزن کل مقوا</dt>
                  <dd>{formatNumber(result.quantities.boardWeightKg, 2)} کیلوگرم</dd>
                </dl>
              </Card>

              {board ? (
                <Card title="شیت‌بندی مقوا" hint={`چیدمان: ${board.label}`}>
                  {board.layouts.map((layout, index) => (
                    <SheetMap
                      key={index}
                      layout={layout}
                      title={
                        board.layouts.length > 1 ? (index === 0 ? 'ورق کفی' : 'ورق درب') : 'ورق ترکیبی'
                      }
                    />
                  ))}
                  <SheetLegend />
                </Card>
              ) : null}

              {result.coverPlan.layouts.length > 0 ? (
                <Card
                  title="شیت‌بندی روکش"
                  hint={result.coverPlan.pattern === 'combined' ? 'ترکیبی روی یک شیت' : 'شیت‌های جداگانه کفی و درب'}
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
                <Line label="مقوا" value={result.pricing.boardCostToman} />
                <Line label="روکش" value={result.pricing.coverCostToman} />
                <Line label="چاپ" value={result.pricing.printCostToman} />
                <Line label="سلفون" value={result.pricing.serlonCostToman} />
                <Line label="اجرت" value={result.pricing.servicesCostToman} />
                <Line label="قالب" value={result.pricing.dieCostToman} />
                <Line label="کلیشه" value={result.pricing.clicheCostToman} />
                <Line label="طلاکوب" value={result.pricing.foilCostToman} />
                <Line label="متعلقات" value={result.pricing.accessoriesCostToman} />
                <Line label="حمل" value={result.pricing.shippingCostToman} />
                <Line label="سایر" value={result.pricing.otherCostToman} />
                <div className="line line--strong">
                  <span>جمع پایه</span>
                  <span className="line__value">{formatToman(result.pricing.baseCostToman)}</span>
                </div>
                <Line label="سود" value={result.pricing.profitToman} />
                <Line label="مالیات" value={result.pricing.taxToman} />
              </Card>
            </>
          )}
        </aside>
      ) : null}

    </div>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="line">
      <span>{label}</span>
      <span className="line__value">{formatToman(value)}</span>
    </div>
  );
}
