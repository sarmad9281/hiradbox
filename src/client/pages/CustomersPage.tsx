import { useEffect, useMemo, useState } from 'react';
import { useApi } from '../lib/useApi';
import { api, ApiError } from '../lib/api';
import type { Customer, Paginated } from '../../shared/types';
import { formatJalaliDateTime, formatNumber } from '../lib/format';
import { useToast } from '../lib/toast-hooks';
import { useAuth } from '../lib/auth-hooks';
import { hasPermission } from '../../shared/permissions';
import {
  Alert,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  TextField,
} from '../components/ui';

interface CustomerFormState {
  name: string;
  phone: string;
  address: string;
  note: string;
}

const EMPTY_FORM: CustomerFormState = { name: '', phone: '', address: '', note: '' };

export default function CustomersPage() {
  const { user } = useAuth();
  // ساخت و ویرایش مشتری فقط با مجوز manage_customers
  const canManage = user ? hasPermission(user, 'manage_customers') : false;
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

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
    return `/customers?${params.toString()}`;
  }, [page, debounced]);

  const { data, loading, error, reload } = useApi<Paginated<Customer>>(path);

  const startCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError(null);
    setShowForm(true);
  };

  const startEdit = (customer: Customer) => {
    setEditing(customer);
    setForm({
      name: customer.name,
      phone: customer.phone ?? '',
      address: customer.address ?? '',
      note: customer.note ?? '',
    });
    setFieldErrors({});
    setFormError(null);
    setShowForm(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const body = {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        note: form.note.trim() || null,
      };
      if (editing) {
        await api.put(`/customers/${editing.id}`, body);
        toast.success('اطلاعات مشتری به‌روزرسانی شد.');
      } else {
        await api.post('/customers', body);
        toast.success('مشتری جدید ثبت شد.');
      }
      setShowForm(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ذخیره اطلاعات مشتری ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="مشتریان"
        subtitle="ثبت و جست‌وجوی مشتریان بر اساس نام و شماره تماس"
        actions={
          canManage ? (
            <button type="button" className="btn btn--primary" onClick={startCreate}>
              ＋ مشتری جدید
            </button>
          ) : null
        }
      />

      <div className="card">
        <div className="field" style={{ marginBottom: 0 }}>
          <label className="field__label" htmlFor="customer-search">
            جست‌وجو
          </label>
          <input
            id="customer-search"
            className="input"
            type="search"
            placeholder="نام شخص/شرکت یا شماره تماس…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      {showForm ? (
        <div className="card">
          <div className="card__header">
            <h2 className="card__title">{editing ? 'ویرایش مشتری' : 'مشتری جدید'}</h2>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setShowForm(false)}>
              انصراف
            </button>
          </div>
          {formError ? <Alert kind="error">{formError}</Alert> : null}
          <form onSubmit={submit} noValidate>
            <TextField
              label="نام شخص یا شرکت"
              value={form.name}
              onChange={(value) => setForm((prev) => ({ ...prev, name: value }))}
              required
              error={fieldErrors.name}
              autoFocus
            />
            <div className="grid grid--2">
              <TextField
                label="شماره تماس"
                value={form.phone}
                onChange={(value) => setForm((prev) => ({ ...prev, phone: value }))}
                error={fieldErrors.phone}
                dir="ltr"
                inputMode="tel"
              />
              <TextField
                label="آدرس"
                value={form.address}
                onChange={(value) => setForm((prev) => ({ ...prev, address: value }))}
                error={fieldErrors.address}
              />
            </div>
            <TextField
              label="توضیحات"
              value={form.note}
              onChange={(value) => setForm((prev) => ({ ...prev, note: value }))}
              error={fieldErrors.note}
            />
            <div className="row">
              <button type="submit" className="btn btn--primary" disabled={saving || !form.name.trim()}>
                {saving ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'ثبت مشتری'}
              </button>
              <button type="button" className="btn" onClick={() => setShowForm(false)}>
                انصراف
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
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon="👤"
            title={debounced ? 'مشتری‌ای با این مشخصات یافت نشد' : 'هنوز مشتری ثبت نشده است'}
            text={debounced ? 'عبارت جست‌وجو را تغییر دهید.' : 'برای ثبت استعلام، ابتدا مشتری را اضافه کنید.'}
            action={
              canManage ? (
                <button type="button" className="btn btn--primary" onClick={startCreate}>
                  افزودن مشتری
                </button>
              ) : null
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>نام</th>
                    <th>تلفن</th>
                    <th>آدرس</th>
                    <th>آخرین ویرایش</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((customer) => (
                    <tr key={customer.id}>
                      <td>{customer.name}</td>
                      <td className="mono">{customer.phone ?? '—'}</td>
                      <td className="tiny">{customer.address ?? '—'}</td>
                      <td className="tiny">{formatJalaliDateTime(customer.updatedAt)}</td>
                      <td className="actions">
                        {canManage ? (
                          <button type="button" className="btn btn--sm" onClick={() => startEdit(customer)}>
                            ویرایش
                          </button>
                        ) : (
                          <span className="tiny muted">فقط مشاهده</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row row--between" style={{ padding: '0.7rem 1rem' }}>
              <span className="tiny muted">
                {formatNumber(data.total)} مشتری — صفحه {formatNumber(page)} از {formatNumber(totalPages)}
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
