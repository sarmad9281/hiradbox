import { formatNumber, formatPercent, formatToman } from '../../engine/jalali';
import type { InvoiceDocument, WorkshopDocument } from '../lib/documents';

/**
 * پیش‌فاکتور مشتری.
 *
 * عمداً هیچ داده داخلی ندارد: نه نرخ مواد، نه وزن ورق، نه تعداد ورق/شیت، نه
 * فرمول، نه ابعاد گسترده، نه پرت، نه ریز هزینه، نه سود و مالیات.
 */
export function InvoiceView({ data }: { data: InvoiceDocument }) {
  const hasCompany = data.companyName || data.companyPhone || data.companyAddress || data.companyNationalId;
  return (
    <article className="doc doc--invoice" dir="rtl">
      <header className="doc__head">
        <div>
          <h1 className="doc__title">{data.title}</h1>
          <p className="doc__sub">{data.boxType}</p>
        </div>
        <div className="doc__meta">
          <div>تاریخ: {data.dateLabel}</div>
          {hasCompany ? (
            <div className="doc__company">
              {data.companyName ? <div>{data.companyName}</div> : null}
              {data.companyPhone ? <div dir="ltr">☎ {data.companyPhone}</div> : null}
              {data.companyAddress ? <div>{data.companyAddress}</div> : null}
              {data.companyNationalId ? <div>شناسه ملی: {data.companyNationalId}</div> : null}
            </div>
          ) : null}
        </div>
      </header>

      <table className="doc__table">
        <tbody>
          <tr>
            <th>مشتری</th>
            <td>{data.customerName || '—'}</td>
          </tr>
          <tr>
            <th>نوع جعبه</th>
            <td>{data.boxType}</td>
          </tr>
          <tr>
            <th>ابعاد داخلی (میلی‌متر)</th>
            <td dir="ltr">
              {formatNumber(data.widthMm)} × {formatNumber(data.lengthMm)} × {formatNumber(data.baseHeightMm)} (کفی)
              {' / '}
              {formatNumber(data.lidHeightMm)} (درب)
            </td>
          </tr>
          <tr>
            <th>تعداد</th>
            <td>{formatNumber(data.quantity)} عدد</td>
          </tr>
          {data.showUnitPrice ? (
            <tr>
              <th>قیمت هر عدد</th>
              <td>{formatToman(data.unitPriceToman)}</td>
            </tr>
          ) : null}
          <tr className="doc__total">
            <th>مبلغ کل</th>
            <td>
              {formatToman(data.totalToman)}
              <span className="doc__rial"> ({formatNumber(data.totalRial)} ریال)</span>
            </td>
          </tr>
        </tbody>
      </table>

      {data.notes ? (
        <section className="doc__notes">
          <h2>توضیحات</h2>
          <p>{data.notes}</p>
        </section>
      ) : null}

      {data.footerNote ? <footer className="doc__footer">{data.footerNote}</footer> : null}
      <footer className="doc__sign">
        <div>امضای فروشنده</div>
        <div>امضای خریدار</div>
      </footer>
    </article>
  );
}

/** تحلیل کارگاه: همه داده‌های محاسبه، شیت‌بندی، نرخ‌ها و ریز هزینه‌ها. */
export function WorkshopView({ data }: { data: WorkshopDocument }) {
  return (
    <article className="doc doc--workshop" dir="rtl">
      <header className="doc__head">
        <div>
          <h1 className="doc__title">{data.title}</h1>
          <p className="doc__sub">{data.boxType} — سند داخلی</p>
        </div>
        <div className="doc__meta">
          <div>تاریخ: {data.dateLabel}</div>
          {data.customerName ? <div>مشتری: {data.customerName}</div> : null}
        </div>
      </header>

      <h2 className="doc__h2">ورودی‌ها</h2>
      <table className="doc__table doc__table--dense">
        <tbody>
          <tr>
            <th>عرض داخلی</th>
            <td>{formatNumber(data.inputs.widthMm)} mm</td>
            <th>طول داخلی</th>
            <td>{formatNumber(data.inputs.lengthMm)} mm</td>
          </tr>
          <tr>
            <th>ارتفاع کفی</th>
            <td>{formatNumber(data.inputs.baseHeightMm)} mm</td>
            <th>ارتفاع درب</th>
            <td>{formatNumber(data.inputs.lidHeightMm)} mm</td>
          </tr>
          <tr>
            <th>تعداد</th>
            <td>{formatNumber(data.inputs.quantity)}</td>
            <th>ضایعات روکش</th>
            <td>{formatPercent(data.inputs.wastePercent)}</td>
          </tr>
          <tr>
            <th>دورریز مقوا</th>
            <td>{formatNumber(data.formula.boardTrimMm)} mm</td>
            <th>آزادتر بودن درب</th>
            <td>{formatNumber(data.formula.lidClearanceMm)} mm</td>
          </tr>
          <tr>
            <th>لب‌برگردان روکش</th>
            <td>{formatNumber(data.formula.coverTurnInMm)} mm</td>
            <th>سود / مالیات</th>
            <td>
              {formatPercent(data.inputs.profitPercent)} / {data.inputs.taxEnabled ? formatPercent(data.inputs.taxPercent) : 'خاموش'}
            </td>
          </tr>
        </tbody>
      </table>

      <h2 className="doc__h2">ابعاد گسترده</h2>
      <table className="doc__table doc__table--dense">
        <thead>
          <tr>
            <th>قطعه</th>
            <th>عرض (mm)</th>
            <th>طول (mm)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>مقوای کفی</td>
            <td>{formatNumber(data.dimensions.board.baseWidthMm)}</td>
            <td>{formatNumber(data.dimensions.board.baseLengthMm)}</td>
          </tr>
          <tr>
            <td>مقوای درب</td>
            <td>{formatNumber(data.dimensions.board.lidWidthMm)}</td>
            <td>{formatNumber(data.dimensions.board.lidLengthMm)}</td>
          </tr>
          <tr>
            <td>روکش کفی</td>
            <td>{formatNumber(data.dimensions.cover.baseWidthMm)}</td>
            <td>{formatNumber(data.dimensions.cover.baseLengthMm)}</td>
          </tr>
          <tr>
            <td>روکش درب</td>
            <td>{formatNumber(data.dimensions.cover.lidWidthMm)}</td>
            <td>{formatNumber(data.dimensions.cover.lidLengthMm)}</td>
          </tr>
        </tbody>
      </table>

      <h2 className="doc__h2">شیت‌بندی و مقادیر</h2>
      <table className="doc__table doc__table--dense">
        <tbody>
          <tr>
            <th>کفی / درب روی هر ورق مقوا</th>
            <td>{data.boardPerSheet ? `${formatNumber(data.boardPerSheet.base)} / ${formatNumber(data.boardPerSheet.lid)} (${formatNumber(data.boardPerSheet.sets)} دست)` : '—'}</td>
          </tr>
          <tr>
            <th>کفی / درب روی هر شیت روکش</th>
            <td>{data.coverPerSheet ? `${formatNumber(data.coverPerSheet.base)} / ${formatNumber(data.coverPerSheet.lid)} (${formatNumber(data.coverPerSheet.sets)} دست)` : '—'}</td>
          </tr>
          <tr>
            <th>تعداد ورق مقوا</th>
            <td>{formatNumber(data.boardSheets)}</td>
          </tr>
          <tr>
            <th>تعداد شیت روکش</th>
            <td>{formatNumber(data.coverSheets)}</td>
          </tr>
          <tr>
            <th>وزن کل مقوا</th>
            <td>{formatNumber(data.boardWeightKg, 2)} کیلوگرم</td>
          </tr>
          <tr>
            <th>پرت چیدمان مقوا</th>
            <td>{formatPercent(data.layoutWastePercent)}</td>
          </tr>
        </tbody>
      </table>

      <h2 className="doc__h2">نرخ‌های استفاده‌شده</h2>
      <table className="doc__table doc__table--dense">
        <tbody>
          <tr>
            <th>مقوا</th>
            <td>
              {data.rates.board.title} — {formatNumber(data.rates.board.sheetWidthMm)}×{formatNumber(data.rates.board.sheetLengthMm)}{' '}
              mm، {formatNumber(data.rates.board.sheetWeightKg, 2)} کیلو، {formatToman(data.rates.board.pricePerKgToman)}/کیلو
            </td>
          </tr>
          <tr>
            <th>روکش</th>
            <td>
              {data.rates.cover.title} — {formatNumber(data.rates.cover.sheetWidthMm)}×{formatNumber(data.rates.cover.sheetLengthMm)}{' '}
              mm، {formatToman(data.rates.cover.pricePerSheetToman)}/شیت
            </td>
          </tr>
        </tbody>
      </table>

      <h2 className="doc__h2">ریز هزینه‌ها</h2>
      <table className="doc__table doc__table--dense">
        <tbody>
          <Row label="مقوا" value={data.pricing.boardCostToman} />
          <Row label="روکش" value={data.pricing.coverCostToman} />
          <Row label="چاپ" value={data.pricing.printCostToman} />
          <Row label="سلفون" value={data.pricing.serlonCostToman} />
          <Row label="اجرت" value={data.pricing.servicesCostToman} />
          <Row label="قالب" value={data.pricing.dieCostToman} />
          <Row label="کلیشه" value={data.pricing.clicheCostToman} />
          <Row label="طلاکوب" value={data.pricing.foilCostToman} />
          <Row label="متعلقات" value={data.pricing.accessoriesCostToman} />
          <Row label="حمل" value={data.pricing.shippingCostToman} />
          <Row label="سایر" value={data.pricing.otherCostToman} />
          <tr className="doc__total">
            <th>جمع پایه</th>
            <td>{formatToman(data.pricing.baseCostToman)}</td>
          </tr>
          <Row label="سود" value={data.profitToman} />
          <Row label="مالیات" value={data.taxToman} />
          <tr className="doc__total">
            <th>مبلغ نهایی</th>
            <td>{formatToman(data.finalTotalToman)}</td>
          </tr>
          <tr className="doc__total">
            <th>قیمت هر عدد</th>
            <td>{formatToman(data.unitPriceToman)}</td>
          </tr>
        </tbody>
      </table>
    </article>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <tr>
      <th>{label}</th>
      <td>{formatToman(value)}</td>
    </tr>
  );
}
