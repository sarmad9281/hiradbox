import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import { useAuth } from '../lib/auth-hooks';
import type { UserListItem } from '../../shared/api-types';
import { PERMISSIONS, type PermissionKey } from '../../shared/permissions';
import { formatJalaliDate } from '../lib/format';
import { Alert, Button, CheckboxField, EmptyState, ErrorState, Loading, PageHeader, TextField } from '../components/ui';

interface ManagersResponse {
  items: UserListItem[];
  primaryUserId: string | null;
  allPermissions: PermissionKey[];
}

export default function AccessPage() {
  const { user: currentUser } = useAuth();
  const { data, loading, error, reload } = useApi<ManagersResponse>('/access/managers');
  const toast = useToast();
  const [savingId, setSavingId] = useState<string | null>(null);
  const [transferTo, setTransferTo] = useState<string | null>(null);
  const [transferPassword, setTransferPassword] = useState('');
  const [transferAcknowledged, setTransferAcknowledged] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);

  if (!currentUser?.isPrimary) {
    return (
      <>
        <PageHeader title="کنترل دسترسی" subtitle="این بخش فقط برای حساب اصلی در دسترس است." />
        <Alert kind="info">برای مشاهده و تغییر مجوز مدیران باید با حساب اصلی وارد شوید.</Alert>
      </>
    );
  }

  if (loading) return <Loading label="در حال دریافت دسترسی‌ها…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const managers = data.items.filter((item) => item.role === 'admin');

  const savePermissions = async (managerId: string, permissions: PermissionKey[]) => {
    setSavingId(managerId);
    try {
      await api.put(`/access/managers/${managerId}/permissions`, { permissions });
      toast.success('دسترسی‌ها ذخیره شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'ذخیره دسترسی ناموفق بود.');
    } finally {
      setSavingId(null);
    }
  };

  const togglePermission = (manager: UserListItem, permission: PermissionKey, next: boolean) => {
    const current = new Set(manager.permissions);
    if (next) current.add(permission);
    else current.delete(permission);
    const ordered = PERMISSIONS.filter((item) => current.has(item.key)).map((item) => item.key);
    void savePermissions(manager.id, ordered);
  };

  const transferPrimary = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!transferTo) return;
    setTransferring(true);
    setTransferError(null);
    try {
      await api.post('/access/primary', {
        userId: transferTo,
        password: transferPassword,
        acknowledged: transferAcknowledged,
      });
      toast.success('حساب اصلی جابه‌جا شد. برای ادامه با حساب جدید وارد شوید.');
      window.location.assign('/');
    } catch (err) {
      if (err instanceof ApiError) {
        setTransferError(err.fieldErrors.password ?? err.fieldErrors.acknowledged ?? err.message);
      } else {
        setTransferError('جابه‌جایی حساب اصلی ناموفق بود.');
      }
    } finally {
      setTransferring(false);
    }
  };

  return (
    <>
      <PageHeader
        title="کنترل دسترسی"
        subtitle="حساب اصلی همه دسترسی‌ها را دارد و مجوزهایش قابل گرفتن نیست. برای بقیه مدیران، هر دسترسی را جداگانه واگذار کنید."
      />

      <Alert kind="info">
        حساب اصلی: <strong>{currentUser.fullName}</strong> — این حساب همیشه به همه بخش‌ها دسترسی دارد و غیرفعال‌شدنی
        نیست. تغییر دسترسی‌ها بلافاصله اعمال می‌شود و در گزارش فعالیت‌ها ثبت می‌گردد.
      </Alert>

      {managers.length === 0 ? (
        <EmptyState
          title="مدیری وجود ندارد"
          text="از بخش مدیریت کاربران یک مدیر بسازید تا دسترسی‌ها را واگذار کنید."
        />
      ) : (
        managers.map((manager) => {
          const isPrimaryRow = manager.isPrimary;
          return (
            <div className="card" key={manager.id}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h2 className="card__title" style={{ marginBottom: 0 }}>
                    {manager.fullName}{' '}
                    {isPrimaryRow ? (
                      <span className="badge badge--primary">حساب اصلی</span>
                    ) : (
                      <span className="badge badge--info">مدیر</span>
                    )}
                  </h2>
                  <div className="tiny muted">
                    <span className="mono">{manager.username}</span> — تاریخ ایجاد: {formatJalaliDate(manager.createdAt)}
                    {!manager.active ? ' — غیرفعال' : ''}
                  </div>
                </div>
                {!isPrimaryRow ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setTransferTo(manager.id);
                      setTransferPassword('');
                      setTransferAcknowledged(false);
                      setTransferError(null);
                    }}
                    disabled={!manager.active}
                  >
                    تعیین به‌عنوان حساب اصلی
                  </Button>
                ) : null}
              </div>

              {isPrimaryRow ? (
                <p className="muted" style={{ marginBottom: 0 }}>
                  همه دسترسی‌ها فعال است. مجوزهای حساب اصلی قابل تغییر نیست.
                </p>
              ) : (
                <div className="grid grid--2" style={{ marginTop: '0.75rem' }}>
                  {/* «کنترل دسترسی» در این فهرست نیست: فقط حساب اصلی آن را دارد */}
                  {PERMISSIONS.map((permission) => (
                    <CheckboxField
                      key={permission.key}
                      label={permission.label}
                      hint={permission.description}
                      checked={manager.permissions.includes(permission.key)}
                      onChange={(next) => togglePermission(manager, permission.key, next)}
                    />
                  ))}
                </div>
              )}
              {savingId === manager.id ? <div className="tiny muted">در حال ذخیره…</div> : null}

              {transferTo === manager.id ? (
                <form onSubmit={transferPrimary} noValidate style={{ marginTop: '0.75rem' }}>
                  <Alert kind="info">
                    با این کار دسترسی «کنترل دسترسی» از حساب شما برداشته و به «{manager.fullName}» منتقل می‌شود. مجوزهای
                    شما به حالت مدیر معمولی برمی‌گردد.
                  </Alert>
                  {transferError ? <Alert kind="error">{transferError}</Alert> : null}
                  <TextField
                    label="رمز عبور خودتان برای تأیید"
                    type="password"
                    value={transferPassword}
                    onChange={setTransferPassword}
                    dir="ltr"
                    required
                  />
                  <CheckboxField
                    label="تأیید می‌کنم که دسترسی کنترل دسترسی از این حساب برداشته شود."
                    checked={transferAcknowledged}
                    onChange={setTransferAcknowledged}
                  />
                  <div className="row">
                    <button type="submit" className="btn btn--primary" disabled={transferring}>
                      {transferring ? 'در حال انتقال…' : 'تأیید جابه‌جایی'}
                    </button>
                    <Button variant="ghost" onClick={() => setTransferTo(null)}>
                      انصراف
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          );
        })
      )}

      <Alert kind="info">
        «کنترل دسترسی» مجوز قابل واگذاری نیست و فقط به حساب اصلی تعلق دارد. هرگاه لازم بود، حساب اصلی را جابه‌جا کنید.
        «مدیریت کاربران» به دارندهٔ آن اجازه می‌دهد فقط کارمندها را ببیند و بسازد؛ مدیران و حساب اصلی برای او نمایش
        داده نمی‌شوند. مدیر تازه‌ساخته‌شده به‌صورت پیش‌فرض همه مجوزهای عملیاتی (مشتریان، نرخ‌ها و استعلام‌ها) را دارد،
        ولی «مدیریت کاربران»، «مدیریت تنظیمات» و «مشاهده گزارش فعالیت‌ها» باید آگاهانه واگذار شوند.
      </Alert>
    </>
  );
}
