import { Link } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import type { DashboardSummary } from '../../shared/types';
import { formatJalaliDateTime, formatNumber, formatToman } from '../lib/format';
import { useAuth } from '../lib/auth-hooks';
import { hasPermission } from '../../shared/permissions';
import { Alert, EmptyState, ErrorState, Loading, PageHeader, StatusBadge } from '../components/ui';

/**
 * داشبورد مجوزمحور.
 *
 * Worker هر بخش را جدا محافظت می‌کند (`null` برای فیلد غیرمجاز)، و این صفحه هم
 * فقط کارت‌ها و بخش‌هایی را می‌سازد که کاربر مجوزشان را دارد؛ بنابراین نه دکمه
 * بی‌اثر نشان داده می‌شود و نه لینک غیرمجاز.
 */
export default function DashboardPage() {
  const { data, loading, error, reload } = useApi<DashboardSummary>('/dashboard');
  const { user, packages } = useAuth();
  const can = (permission: Parameters<typeof hasPermission>[1]) => (user ? hasPermission(user, permission) : false);

  const canViewQuotes = can('view_quotes');
  const canViewCustomers = can('view_customers');
  const canViewRates = can('view_rates');
  const canCreateQuotes = can('create_quotes');
  const canManageCustomers = can('manage_customers');

  if (loading) return <Loading label="در حال دریافت خلاصه وضعیت…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const statCards: { label: string; value: number; hint?: React.ReactNode }[] = [];
  if (canViewQuotes && data.todayQuotes !== null) {
    statCards.push({ label: 'استعلام‌های امروز', value: data.todayQuotes });
    if (data.monthQuotes !== null) statCards.push({ label: 'استعلام‌های این ماه', value: data.monthQuotes });
  }
  if (canViewCustomers && packages.customer && data.totalCustomers !== null) {
    statCards.push({
      label: 'مشتریان',
      value: data.totalCustomers,
      hint: canManageCustomers ? <Link to="/customers">مدیریت مشتریان</Link> : undefined,
    });
  }
  if (canViewRates && data.activeBoardRates !== null && data.activeCoverRates !== null) {
    statCards.push({
      label: 'نرخ‌های فعال',
      value: data.activeBoardRates + data.activeCoverRates,
      hint: (
        <>
          مقوا: {formatNumber(data.activeBoardRates)} — روکش: {formatNumber(data.activeCoverRates)}
        </>
      ),
    });
  }

  const hasAnySection = canViewQuotes || (canViewCustomers && packages.customer) || canViewRates;

  return (
    <>
      <PageHeader
        title="داشبورد"
        subtitle="خلاصه وضعیت استعلام‌ها و نرخ‌های فعال"
        actions={
          canCreateQuotes ? (
            <Link to="/quotes/new" className="btn btn--primary">
              ＋ استعلام جدید
            </Link>
          ) : undefined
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

      {statCards.length > 0 ? (
        <div className="grid grid--4" style={{ marginBottom: '1rem' }}>
          {statCards.map((card) => (
            <div className="stat" key={card.label}>
              <div className="stat__label">{card.label}</div>
              <div className="stat__value">{formatNumber(card.value)}</div>
              {card.hint ? <div className="stat__hint">{card.hint}</div> : null}
            </div>
          ))}
        </div>
      ) : null}

      {/* میان‌برهای سریع فقط برای کارهایی که کاربر مجوزشان را دارد */}
      {canCreateQuotes || canViewRates || user?.isPrimary ? (
        <div className="grid grid--2" style={{ marginBottom: '1rem' }}>
          {canCreateQuotes ? (
            <Link to="/quotes/new" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <strong>استعلام جدید</strong>
              <p className="tiny muted mb-0">محاسبه و ثبت پیش‌فاکتور جعبه دوتکه</p>
            </Link>
          ) : null}
          {canViewRates ? (
            <Link to="/rates" className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <strong>نرخ‌ها</strong>
              <p className="tiny muted mb-0">ثبت و به‌روزرسانی نرخ مقوا و روکش</p>
            </Link>
          ) : null}
          {user?.isPrimary ? (
            <Link to="/project-progress" className="card project-progress__dashboard-link">
              <div className="project-progress__dashboard-link-title">
                <strong>پیشرفت پروژه · موقت</strong>
                <span className="badge badge--primary">حساب اصلی</span>
              </div>
              <p className="tiny muted mb-0">درصد مستقل فازها و مدل‌ها، کارهای باز و تاریخچهٔ تغییرات</p>
            </Link>
          ) : null}
        </div>
      ) : null}

      {canViewQuotes ? (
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
              text={
                canCreateQuotes
                  ? 'اولین استعلام را از طریق دکمه «استعلام جدید» ثبت کنید.'
                  : 'به‌محض ثبت استعلام توسط همکاران، فهرست اینجا نمایش داده می‌شود.'
              }
              action={
                canCreateQuotes ? (
                  <Link to="/quotes/new" className="btn btn--primary">
                    ثبت استعلام
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>شماره</th>
                    {packages.customer ? <th>مشتری</th> : null}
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
                      {packages.customer ? <td>{quote.customerName}</td> : null}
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
      ) : null}

      {!hasAnySection ? (
        <Alert kind="info">
          برای این حساب هیچ‌یک از حوزه‌های استعلام، مشتریان یا نرخ‌ها فعال نشده است. در صورت نیاز، از حساب اصلی
          بخواهید دسترسی لازم را از «کنترل دسترسی» واگذار کند.
        </Alert>
      ) : null}
    </>
  );
}
