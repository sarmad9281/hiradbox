import { Link } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { DashboardSummary } from '../../shared/types';
import { formatJalaliDateTime, formatNumber, formatToman } from '../lib/format';
import { Alert, EmptyState, ErrorState, Loading, PageHeader, StatusBadge } from '../components/ui';

export default function DashboardPage() {
  const { data, loading, error, reload } = useApi<DashboardSummary>('/dashboard');

  if (loading) return <Loading label="در حال دریافت خلاصه وضعیت…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <PageHeader
        title="داشبورد"
        subtitle="خلاصه وضعیت استعلام‌ها و نرخ‌های فعال"
        actions={
          <Link to="/quotes/new" className="btn btn--primary">
            ＋ استعلام جدید
          </Link>
        }
      />

      {data.warnings.length > 0 ? (
        <Alert kind="warning" title="نیاز به توجه">
          <ul>
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="grid grid--4" style={{ marginBottom: '1rem' }}>
        <div className="stat">
          <div className="stat__label">استعلام‌های امروز</div>
          <div className="stat__value">{formatNumber(data.todayQuotes)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">استعلام‌های این ماه</div>
          <div className="stat__value">{formatNumber(data.monthQuotes)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">مشتریان</div>
          <div className="stat__value">{formatNumber(data.totalCustomers)}</div>
          <div className="stat__hint">
            <Link to="/customers">مدیریت مشتریان</Link>
          </div>
        </div>
        <div className="stat">
          <div className="stat__label">نرخ‌های فعال</div>
          <div className="stat__value">{formatNumber(data.activeBoardRates + data.activeCoverRates)}</div>
          <div className="stat__hint">
            مقوا: {formatNumber(data.activeBoardRates)} — روکش: {formatNumber(data.activeCoverRates)}
          </div>
        </div>
      </div>

      <div className="grid grid--2" style={{ marginBottom: '1rem' }}>
        <Link to="/quotes/new" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <strong>استعلام جدید</strong>
          <p className="tiny muted mb-0">محاسبه و ثبت پیش‌فاکتور جعبه دوتکه</p>
        </Link>
        <Link to="/rates" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <strong>نرخ‌ها</strong>
          <p className="tiny muted mb-0">ثبت و به‌روزرسانی نرخ مقوا و روکش</p>
        </Link>
      </div>

      <div className="card card--flush">
        <div className="card__header" style={{ padding: '0.9rem 1rem 0' }}>
          <h2 className="card__title">آخرین استعلام‌ها</h2>
          <Link to="/quotes" className="btn btn--sm btn--ghost">
            همه استعلام‌ها
          </Link>
        </div>
        {data.recentQuotes.length === 0 ? (
          <EmptyState
            icon="🧾"
            title="هنوز استعلامی ثبت نشده است"
            text="اولین استعلام را از طریق دکمه «استعلام جدید» ثبت کنید."
            action={
              <Link to="/quotes/new" className="btn btn--primary">
                ثبت استعلام
              </Link>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>شماره</th>
                  <th>مشتری</th>
                  <th>تیراژ</th>
                  <th>مبلغ نهایی</th>
                  <th>وضعیت</th>
                  <th>تاریخ</th>
                </tr>
              </thead>
              <tbody>
                {data.recentQuotes.map((quote) => (
                  <tr key={quote.id}>
                    <td className="mono">
                      <Link to={`/quotes/${quote.id}`}>{quote.number}</Link>
                    </td>
                    <td>{quote.customerName}</td>
                    <td className="num">{formatNumber(quote.quantity)}</td>
                    <td className="num">{quote.finalTotalToman === null ? '—' : formatToman(quote.finalTotalToman)}</td>
                    <td>
                      <StatusBadge status={quote.status} />
                    </td>
                    <td className="tiny">{formatJalaliDateTime(quote.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
