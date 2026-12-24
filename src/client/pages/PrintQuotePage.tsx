import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { QuoteCustomerPrintResponse } from '../../shared/api-types';
import {
  formatJalaliDateLong,
  formatNumber,
  toJalaliParts,
} from '../../shared/jalali';
import { Alert, ErrorState, Loading } from '../components/ui';

type Currency = 'toman' | 'rial';

export default function PrintQuotePage() {
  const { id } = useParams<{ id: string }>();
  // صفحه چاپ مشتری فقط از endpoint مخصوص خودش استفاده می‌کند (بدون نرخ و ریز هزینه داخلی)
  const { data, loading, error, reload } = useApi<QuoteCustomerPrintResponse>(
    id ? `/quotes/${id}/customer-print` : null,
  );
  const [currency, setCurrency] = useState<Currency>('toman');

  if (loading) return <Loading label="در حال آماده‌سازی پیش‌فاکتور…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const { quote, customer, company, totals, validityDays, invoice } = data;

  if (quote.status !== 'final') {
    return (
      <div className="auth-wrap">
        <div className="card" style={{ maxWidth: '34rem' }}>
          <Alert kind="warning" title="پیش‌فاکتور هنوز نهایی نشده است">
            برای جلوگیری از ارائه مبلغ آزمایشی به مشتری، چاپ پیش‌فاکتور فقط بعد از نهایی‌سازی استعلام مجاز است.
          </Alert>
          <Link to={`/quotes/${quote.id}`} className="btn btn--primary mt-1">
            بازگشت به استعلام
          </Link>
        </div>
      </div>
    );
  }

  const total = quote.finalTotalToman ?? totals.finalTotalToman;
  const amount = currency === 'toman' ? total : total * 10;
  const currencyLabel = currency === 'toman' ? 'تومان' : 'ریال';

  const validityDate = new Date(new Date(quote.createdAt).getTime() + validityDays * 86400000).toISOString();
  const parts = toJalaliParts(quote.createdAt);

  return (
    <>
      <div className="print-toolbar no-print">
        <strong>پیش‌فاکتور مشتری</strong>
        <span className="tiny">
          {quote.number} — {quote.status === 'final' ? 'نهایی' : 'پیش‌نویس (غیرقابل ارائه به مشتری)'}
        </span>
        <span style={{ flex: 1 }} />
        <label className="tiny row" style={{ gap: '0.3rem' }}>
          <input type="radio" name="currency" checked={currency === 'toman'} onChange={() => setCurrency('toman')} />
          تومان
        </label>
        <label className="tiny row" style={{ gap: '0.3rem' }}>
          <input type="radio" name="currency" checked={currency === 'rial'} onChange={() => setCurrency('rial')} />
          ریال
        </label>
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
              <div className="print-header__brand">{company.name}</div>
              <div style={{ fontSize: '9.5pt', whiteSpace: 'pre-line' }}>{company.address}</div>
              {company.phone ? <div style={{ fontSize: '9.5pt' }}>تلفن: {company.phone}</div> : null}
              {company.nationalId ? <div style={{ fontSize: '9.5pt' }}>شناسه ملی: {company.nationalId}</div> : null}
            </div>
            <div className="print-header__meta">
              <div>
                <strong>پیش‌فاکتور</strong>
              </div>
              <div>شماره: {quote.number}</div>
              <div>تاریخ: {formatJalaliDateLong(quote.createdAt)}</div>
              <div>اعتبار تا: {formatJalaliDateLong(validityDate)}</div>
            </div>
          </div>

          <div className="print-title">پیش‌فاکتور فروش — جعبه دوتکه</div>

          <table className="print-table">
            <tbody>
              <tr>
                <th style={{ width: '22%' }}>مشتری</th>
                <td>{customer?.name ?? '—'}</td>
                <th style={{ width: '18%' }}>تلفن</th>
                <td>{customer?.phone ?? '—'}</td>
              </tr>
              <tr>
                <th>آدرس</th>
                <td colSpan={3}>{customer?.address ?? '—'}</td>
              </tr>
            </tbody>
          </table>

          <table className="print-table">
            <thead>
              <tr>
                <th>ردیف</th>
                <th>شرح</th>
                <th>ابعاد داخلی و ارتفاع‌ها (میلی‌متر)</th>
                <th>تیراژ</th>
                <th>مبلغ کل</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ textAlign: 'center' }}>۱</td>
                <td>
                  جعبه دوتکه مقوایی
                  {quote.customerNote ? <div style={{ fontSize: '9pt' }}>{quote.customerNote}</div> : null}
                </td>
                <td className="num">
                  {formatNumber(quote.box.widthMm)} × {formatNumber(quote.box.lengthMm)}
                  <div style={{ fontSize: '8.5pt', marginTop: '1mm' }}>
                    ارتفاع کفی: {formatNumber(quote.box.baseHeightMm)} — ارتفاع درب: {formatNumber(quote.box.lidHeightMm)}
                  </div>
                </td>
                <td className="num">{formatNumber(quote.box.quantity)}</td>
                <td className="num">
                  {formatNumber(amount, 0)} {currencyLabel}
                </td>
              </tr>
            </tbody>
          </table>


          {invoice?.detailEnabled && invoice.lines.length > 0 ? (
            <>
              <table className="print-table" style={{ marginTop: '4mm' }}>
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th>شرح هزینه</th>
                    <th>مبلغ (تومان)</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.lines.map((line, i) => (
                    <tr key={line.key}>
                      <td style={{ textAlign: 'center' }}>{formatNumber(i + 1)}</td>
                      <td>{line.label}</td>
                      <td className="num">
                        {formatNumber(currency === 'toman' ? line.amountToman : line.amountToman * 10, 0)} {currencyLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: '3mm', fontSize: '10pt', lineHeight: 2 }}>
                <div>
                  <span>جمع هزینه‌ها: </span>
                  <strong>
                    {formatNumber(currency === 'toman' ? invoice.baseCostToman : invoice.baseCostToman * 10, 0)} {currencyLabel}
                  </strong>
                </div>
                {invoice.showProfit && invoice.profitToman !== 0 ? (
                  <div>
                    <span>سود: </span>
                    <span>
                      {formatNumber(currency === 'toman' ? invoice.profitToman : invoice.profitToman * 10, 0)} {currencyLabel}
                    </span>
                  </div>
                ) : null}
                {invoice.showDiscount && invoice.discountToman !== 0 ? (
                  <div>
                    <span>تخفیف: </span>
                    <span>
                      {formatNumber(currency === 'toman' ? invoice.discountToman : invoice.discountToman * 10, 0)} {currencyLabel}
                    </span>
                  </div>
                ) : null}
                {invoice.showTax && invoice.taxToman !== 0 ? (
                  <div>
                    <span>مالیات: </span>
                    <span>
                      {formatNumber(currency === 'toman' ? invoice.taxToman : invoice.taxToman * 10, 0)} {currencyLabel}
                    </span>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          <div className="print-total">
            <span>مبلغ نهایی قابل پرداخت</span>
            <span>
              {formatNumber(amount, 0)} {currencyLabel}
            </span>
          </div>

          <div style={{ marginTop: '6mm', fontSize: '9.5pt', lineHeight: 2 }}>
            <div>
              <strong>مدت اعتبار پیش‌فاکتور:</strong> {formatNumber(validityDays)} روز از تاریخ صدور.
            </div>
            {company.note ? <div>{company.note}</div> : null}
          </div>

          <div className="print-footer">
            <span>{company.name}</span>
            <span>
              {parts.year} — صفحه ۱ از ۱
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
