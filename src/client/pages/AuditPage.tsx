import { useState } from 'react';
import { useApi } from '../lib/useApi';
import { formatJalaliDateTime, formatNumber } from '../lib/format';
import { EmptyState, ErrorState, Loading, PageHeader } from '../components/ui';

interface AuditItem {
  id: string;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: unknown;
  createdAt: string;
}

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'ورود',
  'auth.logout': 'خروج',
  'auth.login_failed': 'تلاش ناموفق ورود',
  'user.setup_admin': 'ساخت مدیر اولیه',
  'user.create': 'ساخت کاربر',
  'user.update': 'ویرایش کاربر',
  'user.reset_password': 'تغییر رمز توسط مدیر',
  'user.change_own_password': 'تغییر رمز توسط کاربر',
  'board_rate.create': 'ثبت نرخ مقوا',
  'board_rate.update': 'ویرایش نرخ مقوا',
  'board_rate.new_version': 'نسخه جدید نرخ مقوا',
  'board_rate.delete': 'حذف نرخ مقوا',
  'cover_rate.create': 'ثبت نرخ روکش',
  'cover_rate.update': 'ویرایش نرخ روکش',
  'cover_rate.new_version': 'نسخه جدید نرخ روکش',
  'cover_rate.delete': 'حذف نرخ روکش',
  'settings.update': 'تغییر تنظیمات',
  'customer.create': 'ثبت مشتری',
  'customer.update': 'ویرایش مشتری',
  'quote.create_draft': 'ایجاد پیش‌نویس',
  'quote.update_draft': 'ویرایش پیش‌نویس',
  'quote.finalize': 'نهایی‌سازی استعلام',
  'quote.cancel': 'لغو استعلام',
  'quote.duplicate': 'کپی استعلام',
};

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<{ items: AuditItem[]; total: number; page: number; pageSize: number }>(
    `/audit?page=${page}&pageSize=50`,
  );

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader title="گزارش رویدادها" subtitle="ثبت تغییرات حساس: نرخ‌ها، تنظیمات فرمول، نهایی‌سازی و کاربران" />

      <div className="card card--flush">
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title="رویدادی ثبت نشده است" icon="📋" />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>زمان</th>
                    <th>کاربر</th>
                    <th>رویداد</th>
                    <th>موجودیت</th>
                    <th>جزئیات</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td className="tiny nowrap">{formatJalaliDateTime(item.createdAt)}</td>
                      <td>{item.actorName ?? '—'}</td>
                      <td>{ACTION_LABELS[item.action] ?? item.action}</td>
                      <td className="tiny mono">{item.entityType}</td>
                      <td className="tiny" style={{ maxWidth: 360, overflowWrap: 'anywhere' }}>
                        {item.details ? JSON.stringify(item.details).slice(0, 220) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row row--between" style={{ padding: '0.7rem 1rem' }}>
              <span className="tiny muted">
                {formatNumber(data.total)} رویداد — صفحه {formatNumber(page)} از {formatNumber(totalPages)}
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
