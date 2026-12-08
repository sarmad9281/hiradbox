import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import { useAuth } from '../lib/auth-hooks';
import type { UserListItem } from '../../shared/api-types';
import { hasPermission } from '../../shared/permissions';
import { ROLE_LABELS, formatJalaliDate } from '../lib/format';
import { Alert, EmptyState, ErrorState, Loading, PageHeader, SelectField, TextField } from '../components/ui';

interface UserForm {
  fullName: string;
  username: string;
  password: string;
  role: 'admin' | 'staff';
}

export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const canManage = currentUser ? hasPermission(currentUser, 'manage_users') : false;
  const { data, loading, error, reload } = useApi<UserListItem[]>('/users');
  const isPrimary = Boolean(currentUser?.isPrimary);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<UserForm>({ fullName: '', username: '', password: '', role: 'staff' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      await api.post('/users', {
        fullName: form.fullName.trim(),
        username: form.username.trim(),
        password: form.password,
        // مدیر معمولی همیشه فقط کارمند می‌سازد (سرور هم این را کنترل می‌کند)
        role: isPrimary ? form.role : 'staff',
      });
      toast.success('کاربر جدید ساخته شد.');
      setForm({ fullName: '', username: '', password: '', role: 'staff' });
      setOpen(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ساخت کاربر ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const patch = async (id: string, body: Record<string, unknown>, successMessage: string) => {
    try {
      await api.patch(`/users/${id}`, body);
      toast.success(successMessage);
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'عملیات ناموفق بود.');
    }
  };

  const resetPassword = (user: UserListItem) => {
    const password = window.prompt(`رمز عبور جدید برای «${user.fullName}» (حداقل ۸ کاراکتر، شامل حرف و عدد):`);
    if (password === null) return;
    if (password.length < 8) {
      toast.error('رمز عبور باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    void patch(user.id, { password }, 'رمز عبور تغییر کرد.');
  };

  return (
    <>
      <PageHeader
        title="مدیریت کاربران"
        subtitle="سامانه ثبت‌نام عمومی ندارد؛ کاربران فقط توسط مدیر ساخته می‌شوند."
        actions={
          canManage ? (
            <button type="button" className="btn btn--primary" onClick={() => setOpen((value) => !value)}>
              {open ? 'بستن' : '＋ کاربر جدید'}
            </button>
          ) : null
        }
      />

      {currentUser?.isPrimary ? (
        <Alert kind="info">
          این حساب «حساب اصلی» است. دسترسی مدیران دیگر از صفحه «کنترل دسترسی» واگذار می‌شود. مدیر تازه‌ساخته‌شده
          مجوزهای عملیاتی (مشتریان، نرخ‌ها و استعلام‌ها) را دارد؛ «مدیریت کاربران»، «مدیریت تنظیمات» و «مشاهده گزارش
          فعالیت‌ها» را باید از صفحه «کنترل دسترسی» بدهید.
        </Alert>
      ) : null}

      {open ? (
        <div className="card">
          <h2 className="card__title">کاربر جدید</h2>
          {formError ? <Alert kind="error">{formError}</Alert> : null}
          <form onSubmit={create} noValidate>
            <div className="grid grid--2">
              <TextField
                label="نام و نام خانوادگی"
                value={form.fullName}
                onChange={(value) => setForm((prev) => ({ ...prev, fullName: value }))}
                required
                error={fieldErrors.fullName}
              />
              <TextField
                label="نام کاربری"
                value={form.username}
                onChange={(value) => setForm((prev) => ({ ...prev, username: value }))}
                required
                dir="ltr"
                error={fieldErrors.username}
              />
              <TextField
                label="رمز عبور"
                value={form.password}
                onChange={(value) => setForm((prev) => ({ ...prev, password: value }))}
                type="password"
                required
                dir="ltr"
                error={fieldErrors.password}
                hint="حداقل ۸ کاراکتر، شامل حرف و عدد"
              />
              {isPrimary ? (
                <SelectField
                  label="نقش"
                  value={form.role}
                  onChange={(value) => setForm((prev) => ({ ...prev, role: value as 'admin' | 'staff' }))}
                  options={[
                    { value: 'staff', label: 'کارمند' },
                    { value: 'admin', label: 'مدیر' },
                  ]}
                  required
                />
              ) : (
                <div className="field">
                  <span className="field__label">نقش</span>
                  <div className="tiny muted">با این دسترسی فقط می‌توانید کاربر کارمند بسازید.</div>
                </div>
              )}
            </div>
            <div className="row">
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? 'در حال ساخت…' : 'ساخت کاربر'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="card card--flush">
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data || data.length === 0 ? (
          <EmptyState title="کاربری وجود ندارد" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>نام</th>
                  <th>نام کاربری</th>
                  <th>نقش</th>
                  <th>وضعیت</th>
                  <th>تاریخ ایجاد</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((user) => (
                  <tr key={user.id}>
                    <td>{user.fullName}</td>
                    <td className="mono">{user.username}</td>
                    <td>{ROLE_LABELS[user.role]}</td>
                    <td>
                      {user.isPrimary ? <span className="badge badge--primary">حساب اصلی</span> : null}{' '}
                      <span className={`badge badge--${user.active ? 'active' : 'inactive'}`}>
                        {user.active ? 'فعال' : 'غیرفعال'}
                      </span>
                    </td>
                    <td className="tiny">{formatJalaliDate(user.createdAt)}</td>
                    <td className="actions">
                      {!canManage ? (
                        <span className="tiny muted">بدون مجوز ویرایش</span>
                      ) : (
                        <>
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => void patch(user.id, { active: !user.active }, user.active ? 'کاربر غیرفعال شد.' : 'کاربر فعال شد.')}
                        disabled={user.id === currentUser?.id || user.isPrimary}
                        title={
                          user.isPrimary
                            ? 'حساب اصلی غیرفعال‌شدنی نیست'
                            : user.id === currentUser?.id
                              ? 'غیرفعال‌کردن حساب خودتان مجاز نیست'
                              : undefined
                        }
                      >
                        {user.active ? 'غیرفعال' : 'فعال'}
                      </button>{' '}
                      {isPrimary ? (
                        <button type="button" className="btn btn--sm" onClick={() => resetPassword(user)}>
                          تغییر رمز
                        </button>
                      ) : null}{' '}
                      {isPrimary ? (
                        <button
                          type="button"
                          className="btn btn--sm"
                          disabled={user.isPrimary}
                          title={user.isPrimary ? 'نقش حساب اصلی قابل تغییر نیست' : undefined}
                          onClick={() =>
                            void patch(
                              user.id,
                              { role: user.role === 'admin' ? 'staff' : 'admin' },
                              'نقش کاربر تغییر کرد.',
                            )
                          }
                        >
                          {user.role === 'admin' ? 'تبدیل به کارمند' : 'تبدیل به مدیر'}
                        </button>
                      ) : null}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!isPrimary ? (
        <Alert kind="info">
          با دسترسی «مدیریت کاربران» فقط کاربران کارمند را می‌بینید و می‌توانید بسازید. مدیران و حساب اصلی در این
          فهرست نمایش داده نمی‌شوند.
        </Alert>
      ) : null}
      <Alert kind="info">
        غیرفعال‌کردن یا تغییر نقش آخرین مدیر فعال مجاز نیست. حساب اصلی نه غیرفعال می‌شود و نه نقشش تغییر می‌کند.
        رمزها با PBKDF2-SHA256 و salt مستقل ذخیره می‌شوند.
      </Alert>
    </>
  );
}
