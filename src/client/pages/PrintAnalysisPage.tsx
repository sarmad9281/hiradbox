import { Link, useParams } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { QuoteWorkshopResponse } from '../../shared/api-types';
import {
  COVER_KIND_LABELS,
  formatJalaliDateTime,
  formatNumber,
  formatPercent,
  formatToman,
} from '../lib/format';
import { ErrorState, Loading } from '../components/ui';
import { pricingLineItems } from '../lib/pricing-display';
import { SheetLegend, SheetMap } from '../components/SheetMap';

export default function PrintAnalysisPage() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useApi<QuoteWorkshopResponse>(id ? `/quotes/${id}/workshop-analysis` : null);

  if (loading) return <Loading label="در حال آماده‌سازی برگه تحلیل…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const { quote, customer, result, boardRate, coverRate, settings, constants, createdByName, finalizedByName } = data;
  const lidBoardRate = data.lidBoardRate ?? boardRate;
  const boardPlan = result.chosenBoardPlan;
  const costLines = pricingLineItems(result.pricing);

  return (
    <>
      <div className="print-toolbar no-print">
        <strong>برگه تحلیل کارگاه (داخلی)</strong>
        <span className="tiny">{quote.number}</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn--primary btn--sm" onClick={() => window.print()}>
          چاپ / ذخیره PDF
        </button>
        <Link to={`/quotes/${quote.id}`} className="btn btn--sm">
          بازگشت
        </Link>
      </div>

      <div className="print-page">
        <div className="print-sheet">
          <div className="print-header">
            <div>
              <div className="print-header__brand">{settings.companyName}</div>
              <div style={{ fontSize: '9.5pt' }}>برگه تحلیل کارگاه — محرمانه داخلی</div>
            </div>
            <div className="print-header__meta">
              <div>شماره: {quote.number}</div>
              <div>تاریخ ثبت: {formatJalaliDateTime(quote.createdAt)}</div>
              <div>ثبت‌کننده: {createdByName}</div>
              {finalizedByName ? <div>نهایی‌کننده: {finalizedByName}</div> : null}
              <div>منبع: {data.isSnapshot ? 'snapshot' : 'محاسبه زنده'}</div>
            </div>
          </div>

          <table className="print-table">
            <tbody>
              <tr>
                <th style={{ width: '20%' }}>مشتری</th>
                <td>{customer?.name ?? '—'}</td>
                <th style={{ width: '16%' }}>تلفن</th>
                <td>{customer?.phone ?? '—'}</td>
              </tr>
              <tr>
                <th>مدل</th>
                <td>جعبه دوتکه معمولی</td>
                <th>تیراژ</th>
                <td>{formatNumber(quote.input.quantity)}</td>
              </tr>
            </tbody>
          </table>

          <h3 style={{ marginTop: '5mm', fontSize: '11pt' }}>۱) ورودی‌های سفارش</h3>
          <table className="print-table">
            <tbody>
              <tr>
                <th>عرض داخلی (W)</th>
                <td className="num">{formatNumber(quote.input.widthMm)} mm</td>
                <th>طول داخلی (L)</th>
                <td className="num">{formatNumber(quote.input.lengthMm)} mm</td>
              </tr>
              <tr>
                <th>ارتفاع کفی</th>
                <td className="num">{formatNumber(quote.input.baseHeightMm)} mm</td>
                <th>ارتفاع درب</th>
                <td className="num">{formatNumber(quote.input.lidHeightMm)} mm</td>
              </tr>
              <tr>
                <th>پرت پلکانی مقوا / روکش</th>
                <td className="num">{formatPercent(result.quantities.boardWastePercent)} / {formatPercent(result.quantities.wastePercent)}</td>
                <th>شیت اضافه روکش</th>
                <td className="num">{formatNumber(quote.input.extraCoverSheets)}</td>
              </tr>
              <tr>
                <th>چاپ چهاررنگ</th>
                <td>{quote.input.fourColorPrintEnabled ? 'دارد (۴ زینک)' : 'ندارد'}</td>
                <th>UV موضعی</th>
                <td>{quote.input.uvEnabled ? 'دارد' : 'ندارد'}</td>
              </tr>
              {quote.input.uvEnabled ? (
                <tr>
                  <th>سطح UV / فیلم دستی</th>
                  <td className="num">
                    {formatNumber(quote.input.uvAreaWidthCm)}×{formatNumber(quote.input.uvAreaHeightCm)} cm —{' '}
                    {formatToman(quote.input.uvFilmCostToman)}
                  </td>
                  <th>حداقل تیراژ UV</th>
                  <td className="num">{formatNumber(settings.uvMinimumQuantity)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>

          <h3 style={{ marginTop: '4mm', fontSize: '11pt' }}>۲) ابعاد گسترده چهار قطعه</h3>
          <table className="print-table">
            <thead>
              <tr>
                <th>قطعه</th>
                <th>عرض (mm)</th>
                <th>طول (mm)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>مقوای کفی</th>
                <td className="num">{formatNumber(result.dimensions.board.baseWidthMm)}</td>
                <td className="num">{formatNumber(result.dimensions.board.baseLengthMm)}</td>
              </tr>
              <tr>
                <th>مقوای درب</th>
                <td className="num">{formatNumber(result.dimensions.board.lidWidthMm)}</td>
                <td className="num">{formatNumber(result.dimensions.board.lidLengthMm)}</td>
              </tr>
              <tr>
                <th>روکش کفی</th>
                <td className="num">{formatNumber(result.dimensions.cover.baseWidthMm)}</td>
                <td className="num">{formatNumber(result.dimensions.cover.baseLengthMm)}</td>
              </tr>
              <tr>
                <th>روکش درب</th>
                <td className="num">{formatNumber(result.dimensions.cover.lidWidthMm)}</td>
                <td className="num">{formatNumber(result.dimensions.cover.lidLengthMm)}</td>
              </tr>
            </tbody>
          </table>
          <div style={{ fontSize: '9pt' }}>
            ثابت‌های snapshot: BOARD_TRIM={formatNumber(constants.boardTrimMm)}mm، LID_CLEARANCE=
            {formatNumber(constants.lidClearanceMm)}mm، COVER_TURN_IN={formatNumber(constants.coverTurnInMm)}mm
          </div>

          <h3 style={{ marginTop: '4mm', fontSize: '11pt' }}>۳) مواد و شیت‌بندی</h3>
          <table className="print-table">
            <tbody>
              <tr>
                <th>مقوا</th>
                <td>
                  {boardRate?.title ?? '—'} — {formatNumber(boardRate?.thicknessMm ?? 0, 1)} mm —{' '}
                  {formatNumber(boardRate?.sheetWidthMm ?? 0)}×{formatNumber(boardRate?.sheetLengthMm ?? 0)} mm
                </td>
                <th>قیمت کیلو / وزن ورق</th>
                <td className="num">
                  {formatToman(boardRate?.pricePerKgToman ?? 0)} / {formatNumber(boardRate?.sheetWeightKg ?? 0, 2)} kg
                </td>
              </tr>
              <tr>
                <th>مقوای در</th>
                <td>
                  {lidBoardRate?.title ?? '—'} — {formatNumber(lidBoardRate?.thicknessMm ?? 0, 1)} mm —{' '}
                  {formatNumber(lidBoardRate?.sheetWidthMm ?? 0)}×{formatNumber(lidBoardRate?.sheetLengthMm ?? 0)} mm
                </td>
                <th>قیمت کیلو / وزن ورق</th>
                <td className="num">{formatToman(lidBoardRate?.pricePerKgToman ?? 0)} / {formatNumber(lidBoardRate?.sheetWeightKg ?? 0, 2)} kg</td>
              </tr>
              <tr>
                <th>روکش</th>
                <td>
                  {coverRate?.title ?? '—'} ({coverRate ? COVER_KIND_LABELS[coverRate.kind] ?? coverRate.kind : '—'}) —{' '}
                  {formatNumber(coverRate?.sheetWidthMm ?? 0)}×{formatNumber(coverRate?.sheetLengthMm ?? 0)} mm
                </td>
                <th>قیمت شیت / گلاسه</th>
                <td className="num">
                  {coverRate?.kind === 'glossy' ? 'از تنظیمات کاغذ و سلفون' : formatToman(coverRate?.pricePerSheetToman ?? 0)}
                </td>
              </tr>
              <tr>
                <th>چیدمان مقوا</th>
                <td>{boardPlan?.label ?? '—'}</td>
                <th>کفی/درب در هر ورق</th>
                <td className="num">
                  {formatNumber(boardPlan?.basePerSheet ?? 0)} / {formatNumber(boardPlan?.lidPerSheet ?? 0)}
                </td>
              </tr>
              <tr>
                <th>ورق موردنیاز</th>
                <td className="num">{formatNumber(result.quantities.boardSheets)}</td>
                <th>پرت ورق</th>
                <td className="num">{formatPercent(boardPlan?.wastePercent ?? 0)}</td>
              </tr>
              <tr>
                <th>چیدمان روکش</th>
                <td>{result.coverPlan.pattern === 'combined' ? 'ترکیبی روی یک شیت' : 'شیت جداگانه کفی و درب'}</td>
                <th>بازده کفی/درب</th>
                <td className="num">
                  {formatNumber(result.coverPlan.basePerSheet)} / {formatNumber(result.coverPlan.lidPerSheet)}
                </td>
              </tr>
              <tr>
                <th>شیت موردنیاز</th>
                <td className="num">{formatNumber(result.quantities.coverSheets)}</td>
                <th>پرت شیت</th>
                <td className="num">{formatPercent(result.coverPlan.wastePercent)}</td>
              </tr>
              <tr>
                <th>شیت اضافه روکش</th>
                <td className="num">{formatNumber(result.quantities.extraCoverSheets)}</td>
                <th>ست مقوا با ضایعات</th>
                <td className="num">{formatNumber(result.quantities.piecesWithWaste)}</td>
              </tr>
            </tbody>
          </table>

          <h3 style={{ marginTop: '4mm', fontSize: '11pt' }}>۴) نقشه شیت‌بندی</h3>
          <div
            style={{
              display: 'flex',
              gap: '4mm',
              flexWrap: 'wrap',
              alignItems: 'flex-start',
              marginBottom: '2mm',
            }}
          >
            {boardPlan?.layouts.map((layout, index) => (
              <div key={`board-${index}`} style={{ width: '46%' }}>
                <div style={{ fontSize: '9pt', marginBottom: '1mm' }}>
                  مقوا — {boardPlan.layouts.length > 1 ? (index === 0 ? 'ورق کفی' : 'ورق درب') : 'ورق ترکیبی'}
                </div>
                <SheetMap layout={layout} />
              </div>
            ))}
            {result.coverPlan.layouts.map((layout, index) => (
              <div key={`cover-${index}`} style={{ width: '46%' }}>
                <div style={{ fontSize: '9pt', marginBottom: '1mm' }}>
                  روکش — {result.coverPlan.pattern === 'combined' ? 'شیت ترکیبی' : index === 0 ? 'شیت کفی' : 'شیت درب'}
                </div>
                <SheetMap layout={layout} />
              </div>
            ))}
          </div>
          <SheetLegend />

          <h3 style={{ marginTop: '4mm', fontSize: '11pt' }}>۵) ریز هزینه‌ها (تومان)</h3>
          <table className="print-table">
            <tbody>
              {costLines.filter((_, index) => index % 2 === 0).map((line, rowIndex) => {
                const next = costLines[rowIndex * 2 + 1];
                return (
                  <tr key={line.label}>
                    <th>{line.label}</th>
                    <td className="num">{formatToman(line.amountToman)}</td>
                    {next ? (
                      <>
                        <th>{next.label}</th>
                        <td className="num">{formatToman(next.amountToman)}</td>
                      </>
                    ) : (
                      <>
                        <th />
                        <td />
                      </>
                    )}
                  </tr>
                );
              })}
              <tr>
                <th>جمع پایه</th>
                <td className="num">{formatToman(result.pricing.baseCostToman)}</td>
                <th>سود ({formatPercent(quote.input.profitPercent)})</th>
                <td className="num">{formatToman(result.pricing.profitToman)}</td>
              </tr>
              <tr>
                <th>تخفیف</th>
                <td className="num">{formatToman(result.pricing.discountToman)}</td>
                <th>مالیات</th>
                <td className="num">{formatToman(result.pricing.taxToman)}</td>
              </tr>
            </tbody>
          </table>
          <div className="print-total">
            <span>مبلغ نهایی (تومان)</span>
            <span>{formatToman(result.pricing.finalTotalToman)}</span>
          </div>
          <div style={{ fontSize: '9pt', marginTop: '2mm' }}>
            قیمت واحد هر جعبه: {formatToman(result.totals.unitPriceToman)} — معادل ریالی مبلغ نهایی:{' '}
            {formatNumber(result.totals.finalTotalRial)} ریال
          </div>

          {quote.internalNote ? (
            <div style={{ marginTop: '4mm', fontSize: '9.5pt', border: '1px solid #bbb', padding: '2mm 3mm' }}>
              <strong>توضیحات داخلی:</strong> {quote.internalNote}
            </div>
          ) : null}

          <div style={{ marginTop: '4mm', fontSize: '9pt' }}>
            ترتیب محاسبه: جمع پایه ← افزودن سود ← کسر تخفیف ← افزودن مالیات ← مبلغ نهایی
          </div>

          <div className="print-footer">
            <span>{settings.companyName} — برگه داخلی</span>
            <span>{quote.number}</span>
          </div>
        </div>
      </div>
    </>
  );
}
