import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { QuoteDetailResponse } from '../../shared/api-types';
import {
  formatJalaliDateLong,
  formatNumber,
  toJalaliParts,
} from '../../shared/jalali';
import { Alert, ErrorState, Loading } from '../components/ui';

type Currency = 'toman' | 'rial';

export default function PrintQuotePage() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useApi<QuoteDetailResponse>(id ? `/quotes/${id}` : null);
  const [currency, setCurrency] = useState<Currency>('toman');

  if (loading) return <Loading label="در حال آماده‌سازی پیش‌فاکتور…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const { quote, customer, result, settings } = data;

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

  const total = quote.finalTotalToman ?? result.totals.finalTotalToman;
  const amount = currency === 'toman' ? total : total * 10;
  const currencyLabel = currency === 'toman' ? 'تومان' : 'ریال';

  const validityDate = new Date(new Date(quote.createdAt).getTime() + settings.quoteValidityDays * 86400000).toISOString();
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
              <div className="print-header__brand">{settings.companyName}</div>
              <div style={{ fontSize: '9.5pt', whiteSpace: 'pre-line' }}>{settings.companyAddress}</div>
              {settings.companyPhone ? <div style={{ fontSize: '9.5pt' }}>تلفن: {settings.companyPhone}</div> : null}
              {settings.companyNationalId ? (
                <div style={{ fontSize: '9.5pt' }}>شناسه ملی: {settings.companyNationalId}</div>
              ) : null}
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
                  {formatNumber(quote.input.widthMm)} × {formatNumber(quote.input.lengthMm)}
                  <div style={{ fontSize: '8.5pt', marginTop: '1mm' }}>
                    ارتفاع کفی: {formatNumber(quote.input.baseHeightMm)} — ارتفاع درب: {formatNumber(quote.input.lidHeightMm)}
                  </div>
                </td>
                <td className="num">{formatNumber(quote.input.quantity)}</td>
                <td className="num">
                  {formatNumber(amount, 0)} {currencyLabel}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="print-total">
            <span>مبلغ نهایی قابل پرداخت</span>
            <span>
              {formatNumber(amount, 0)} {currencyLabel}
            </span>
          </div>

          <div style={{ marginTop: '6mm', fontSize: '9.5pt', lineHeight: 2 }}>
            <div>
              <strong>مدت اعتبار پیش‌فاکتور:</strong> {formatNumber(settings.quoteValidityDays)} روز از تاریخ صدور.
            </div>
            {settings.companyNote ? <div>{settings.companyNote}</div> : null}
          </div>

          <div className="print-footer">
            <span>{settings.companyName}</span>
            <span>
              {parts.year} — صفحه ۱ از ۱
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
