import type { QuotePreviewResponse } from '../../shared/api-types';
import { formatMm, formatNumber, formatPercent, formatToman } from '../lib/format';
import { Alert, Loading } from './ui';
import { SheetLegend, SheetMap } from './SheetMap';

/**
 * پنل خلاصه محاسبه: پیش‌نمایش زنده ابعاد، شیت‌بندی و مبالغ.
 * محاسبه معتبر نهایی همیشه در Worker انجام می‌شود؛ این پنل فقط پیش‌نمایش است.
 */
export function QuoteSummaryPanel({
  preview,
  loading,
  error,
  canAnalyze = true,
}: {
  preview: QuotePreviewResponse | null;
  loading: boolean;
  error: string | null;
  /** بدون مجوز تحلیل کارگاه، Worker داده داخلی (نرخ، شیت، نقشه، ریز هزینه) نمی‌فرستد */
  canAnalyze?: boolean;
}) {
  if (!canAnalyze) {
    return (
      <Alert kind="info">
        برای دیدن تحلیل کارگاه (نرخ‌ها، شیت‌بندی و ریز هزینه‌ها) مجوز «مشاهده تحلیل کارگاه» لازم است.
        ذخیره و نهایی‌سازی استعلام بدون این تحلیل هم انجام می‌شود.
      </Alert>
    );
  }
  if (loading && !preview) return <Loading label="در حال محاسبه…" />;
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!preview) {
    return (
      <Alert kind="info">
        پس از تکمیل ابعاد، نرخ‌ها و تیراژ، نتیجه محاسبه در این بخش نمایش داده می‌شود.
      </Alert>
    );
  }
  if (!preview.analysis) {
    return (
      <Alert kind="info">
        تحلیل تفصیلی برای این حساب ارسال نشده است. مبلغ نهایی:{' '}
        {formatToman(preview.totals.finalTotalToman)}
      </Alert>
    );
  }

  const { result, constants, boardRate, coverRate } = preview.analysis;
  const boardPlan = result.chosenBoardPlan;
  const coverLayout = result.coverPlan.layout;

  return (
    <div className="stack">
      {result.errors.length > 0 ? (
        <Alert kind="error" title="محاسبه معتبر نیست">
          <ul>
            {result.errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {result.warnings.length > 0 ? (
        <Alert kind="warning">
          <ul>
            {result.warnings.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="card" style={{ marginBottom: 0 }}>
        <h3 className="card__title">ابعاد گسترده (میلی‌متر)</h3>
        <div className="print-kv tiny" style={{ gridTemplateColumns: 'max-content 1fr' }}>
          <dt>مقوای کفی</dt>
          <dd className="mono">
            {formatNumber(result.dimensions.board.baseWidthMm)} × {formatNumber(result.dimensions.board.baseLengthMm)}
          </dd>
          <dt>مقوای درب</dt>
          <dd className="mono">
            {formatNumber(result.dimensions.board.lidWidthMm)} × {formatNumber(result.dimensions.board.lidLengthMm)}
          </dd>
          <dt>روکش کفی</dt>
          <dd className="mono">
            {formatNumber(result.dimensions.cover.baseWidthMm)} × {formatNumber(result.dimensions.cover.baseLengthMm)}
          </dd>
          <dt>روکش درب</dt>
          <dd className="mono">
            {formatNumber(result.dimensions.cover.lidWidthMm)} × {formatNumber(result.dimensions.cover.lidLengthMm)}
          </dd>
        </div>
        <p className="tiny muted mt-1 mb-0">
          ثابت‌های فرمول: برش مقوا {formatMm(constants.boardTrimMm)}، لقی درب {formatMm(constants.lidClearanceMm)}،
          تا خوردگی روکش {formatMm(constants.coverTurnInMm)}
        </p>
      </div>

      {boardPlan ? (
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 className="card__title">شیت‌بندی مقوا</h3>
          <div className="print-kv tiny">
            <dt>چیدمان</dt>
            <dd>{boardPlan.label}</dd>
            <dt>کفی در هر ورق</dt>
            <dd className="mono">{formatNumber(boardPlan.basePerSheet)}</dd>
            <dt>درب در هر ورق</dt>
            <dd className="mono">{formatNumber(boardPlan.lidPerSheet)}</dd>
            <dt>ست کامل در هر ورق</dt>
            <dd className="mono">{formatNumber(boardPlan.setsPerSheet)}</dd>
            <dt>ورق موردنیاز</dt>
            <dd className="mono">{formatNumber(result.quantities.boardSheets)}</dd>
            <dt>پرت</dt>
            <dd className="mono">{formatPercent(boardPlan.wastePercent)}</dd>
            <dt>ورق</dt>
            <dd className="mono">
              {formatNumber(boardRate.sheetWidthMm)} × {formatNumber(boardRate.sheetLengthMm)} mm
            </dd>
          </div>
          <div className="mt-1">
            {boardPlan.layouts.map((layout, index) => (
              <div key={index} style={{ marginBottom: '0.6rem' }}>
                <SheetMap
                  layout={layout}
                  title={
                    boardPlan.layouts.length > 1
                      ? index === 0
                        ? 'ورق کفی'
                        : 'ورق درب'
                      : 'نقشه ورق ترکیبی'
                  }
                />
              </div>
            ))}
            <SheetLegend showLid={boardPlan.layouts.length === 1} />
          </div>
          {result.boardPlan.alternatives.length > 1 ? (
            <details className="mt-1">
              <summary className="tiny muted" style={{ cursor: 'pointer' }}>
                مقایسه راهبردهای شیت‌بندی
              </summary>
              <ul className="tiny muted" style={{ paddingInlineStart: '1.1rem', marginTop: '0.4rem' }}>
                {result.boardPlan.alternatives.map((alternative) => (
                  <li key={alternative.pattern}>
                    {alternative.label}: {formatNumber(alternative.sheetsNeeded)} ورق، پرت{' '}
                    {formatPercent(alternative.wastePercent)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}

      <div className="card" style={{ marginBottom: 0 }}>
        <h3 className="card__title">شیت‌بندی روکش</h3>
        <div className="print-kv tiny">
          <dt>ست در هر شیت</dt>
          <dd className="mono">{formatNumber(result.coverPlan.setsPerSheet)}</dd>
          <dt>شیت موردنیاز</dt>
          <dd className="mono">{formatNumber(result.quantities.coverSheets)}</dd>
          <dt>پرت</dt>
          <dd className="mono">{formatPercent(result.coverPlan.wastePercent)}</dd>
          <dt>شیت</dt>
          <dd className="mono">
            {formatNumber(coverRate.sheetWidthMm)} × {formatNumber(coverRate.sheetLengthMm)} mm
          </dd>
        </div>
        {coverLayout ? (
          <div className="mt-1">
            <SheetMap layout={coverLayout} title="نقشه شیت روکش" />
            <SheetLegend />
          </div>
        ) : null}
      </div>

      <div className="card" style={{ marginBottom: 0 }}>
        <h3 className="card__title">جمع هزینه‌ها</h3>
        <div className="summary-line">
          <span>
            مقوا ({formatNumber(result.quantities.boardSheets)} ورق ×{' '}
            {formatToman(Math.round(boardRate.pricePerKgToman * boardRate.sheetWeightKg))})
          </span>
          <span className="summary-line__value">{formatToman(result.pricing.boardCostToman)}</span>
        </div>
        <div className="summary-line">
          <span>
            روکش ({formatNumber(result.quantities.coverSheets)} شیت × {formatToman(coverRate.pricePerSheetToman)})
          </span>
          <span className="summary-line__value">{formatToman(result.pricing.coverCostToman)}</span>
        </div>
        {[
          ['خدمات و اجرت دستی', result.pricing.servicesCostToman],
          ['چاپ و سلفون دستی', result.pricing.printCostToman],
          ['متعلقات دستی', result.pricing.accessoriesCostToman],
          ['سایر هزینه‌ها', result.pricing.otherCostToman],
        ].map(([label, value]) => (
          <div className="summary-line" key={String(label)}>
            <span>{label}</span>
            <span className="summary-line__value">{formatToman(Number(value))}</span>
          </div>
        ))}
        <div className="summary-line" style={{ fontWeight: 700 }}>
          <span>جمع پایه</span>
          <span className="summary-line__value">{formatToman(result.pricing.baseCostToman)}</span>
        </div>
        <div className="summary-line">
          <span>سود (درصد)</span>
          <span className="summary-line__value">{formatToman(result.pricing.profitToman)}</span>
        </div>
        <div className="summary-line">
          <span>تخفیف</span>
          <span className="summary-line__value">− {formatToman(result.pricing.discountToman)}</span>
        </div>
        <div className="summary-line">
          <span>مالیات</span>
          <span className="summary-line__value">{formatToman(result.pricing.taxToman)}</span>
        </div>
        <div className="summary-line summary-line--total">
          <span>مبلغ نهایی</span>
          <span className="summary-line__value">{formatToman(result.totals.finalTotalToman)}</span>
        </div>
        <p className="tiny muted mt-1 mb-0">
          قیمت واحد هر جعبه: {formatToman(result.totals.unitPriceToman)} — نمایش ریالی:{' '}
          {formatNumber(result.totals.finalTotalRial)} ریال
        </p>
      </div>
    </div>
  );
}
