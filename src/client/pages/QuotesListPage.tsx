import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/useApi';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth-hooks';
import { useToast } from '../lib/toast-hooks';
import type { Paginated, QuoteListItem } from '../../shared/types';
import { hasPermission, type PermissionKey } from '../../shared/permissions';
import { formatJalaliDate, formatNumber, formatToman, jalaliStringToIso } from '../lib/format';
import { EmptyState, ErrorState, Loading, PageHeader, SelectField, StatusBadge, TextField } from '../components/ui';

export default function QuotesListPage() {
  const { user, packages } = useAuth();
  const toast = useToast();
  const can = (permission: PermissionKey) => (user ? hasPermission(user, permission) : false);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const path = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (debounced) params.set('q', debounced);
    if (status) params.set('status', status);
    // تاریخ‌ها در رابط کاربری شمسی وارد می‌شوند و به ISO تبدیل می‌گردند؛ ورودی نامعتبر یعنی بدون فیلتر تاریخ
    const fromIso = dateFrom ? jalaliStringToIso(dateFrom) : null;
    if (fromIso) params.set('from', fromIso);
    const toIso = dateTo ? jalaliStringToIso(dateTo) : null;
    if (toIso) params.set('to', toIso);
    return `/quotes?${params.toString()}`;
  }, [page, debounced, status, dateFrom, dateTo]);

  const { data, loading, error, reload } = useApi<Paginated<QuoteListItem>>(path);

  const removeQuote = async (quote: QuoteListItem) => {
    if (!window.confirm(`استعلام ${quote.number} برای همیشه حذف شود؟ این کار قابل برگشت نیست.`)) return;
    try {
      await api.delete(`/quotes/${quote.id}`);
      toast.success('استعلام حذف شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'حذف استعلام ناموفق بود.');
    }
  };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="استعلام‌ها"
        subtitle={packages.customer ? 'جست‌وجو با شماره استعلام، نام مشتری، تلفن و تاریخ' : 'فهرست استعلام‌ها بر اساس وضعیت و تاریخ'}
        actions={
          <Link to="/quotes/new" className="btn btn--primary">
            ＋ استعلام جدید
          </Link>
        }
      />

      <div className="card">
        <div className="grid grid--2">
          {packages.customer ? (
            <TextField
              label="جست‌وجو"
              value={query}
              onChange={setQuery}
              placeholder="شماره استعلام، نام مشتری یا تلفن…"
              type="search"
            />
          ) : null}
          <SelectField
            label="وضعیت"
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'همه' },
              { value: 'draft', label: 'پیش‌نویس' },
              { value: 'final', label: 'نهایی' },
              { value: 'cancelled', label: 'لغو شده' },
            ]}
          />
        </div>
        <div className="grid grid--3">
          <TextField
            label="از تاریخ"
            value={dateFrom}
            onChange={(value) => {
              setDateFrom(value);
              setPage(1);
            }}
            type="text"
            dir="ltr"
            inputMode="numeric"
            placeholder="۱۴۰۵/۰۱/۰۱"
            hint="تاریخ شمسی؛ مثل ۱۴۰۵/۰۳/۱۵"
          />
          <TextField
            label="تا تاریخ"
            value={dateTo}
            onChange={(value) => {
              setDateTo(value);
              setPage(1);
            }}
            type="text"
            dir="ltr"
            inputMode="numeric"
            placeholder="۱۴۰۵/۱۲/۲۹"
            hint="تاریخ شمسی؛ مثل ۱۴۰۵/۰۳/۱۵"
          />
          <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: '0.85rem' }}>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => {
                setQuery('');
                setStatus('');
                setDateFrom('');
                setDateTo('');
                setPage(1);
              }}
            >
              پاک کردن فیلترها
            </button>
          </div>
        </div>
      </div>

      <div className="card card--flush">
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon="🧾"
            title="استعلامی یافت نشد"
            text="با فیلترهای فعلی نتیجه‌ای وجود ندارد. فیلترها را تغییر دهید یا استعلام جدید ثبت کنید."
            action={
              <Link to="/quotes/new" className="btn btn--primary">
                استعلام جدید
              </Link>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>شماره</th>
                    {packages.customer ? <th>مشتری</th> : null}
                    {packages.customer ? <th>تلفن</th> : null}
                    <th>تیراژ</th>
                    <th>مبلغ نهایی</th>
                    <th>وضعیت</th>
                    <th>تاریخ ثبت</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((quote) => (
                    <tr key={quote.id}>
                      <td className="mono nowrap">
                        <Link to={`/quotes/${quote.id}`}>{quote.number}</Link>
                      </td>
                      {packages.customer ? <td>{quote.customerName}</td> : null}
                      {packages.customer ? <td className="mono tiny">{quote.customerPhone ?? '—'}</td> : null}
                      <td className="num">{formatNumber(quote.quantity)}</td>
                      <td className="num">
                        {quote.finalTotalToman === null ? '—' : formatToman(quote.finalTotalToman)}
                      </td>
                      <td>
                        <StatusBadge status={quote.status} />
                      </td>
                      <td className="tiny nowrap">{formatJalaliDate(quote.createdAt)}</td>
                      <td className="actions">
                        <Link to={`/quotes/${quote.id}`} className="btn btn--sm">
                          جزئیات
                        </Link>
                        {can('delete_quotes') ? (
                          <button
                            type="button"
                            className="btn btn--sm btn--danger"
                            onClick={() => void removeQuote(quote)}
                          >
                            حذف
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row row--between" style={{ padding: '0.7rem 1rem' }}>
              <span className="tiny muted">
                {formatNumber(data.total)} استعلام — صفحه {formatNumber(page)} از {formatNumber(totalPages)}
              </span>
              <span className="row">
                <button type="button" className="btn btn--sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  قبلی
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  بعدی
                </button>
              </span>
            </div>
          </>
        )}
      </div>
    </>
  );
}
