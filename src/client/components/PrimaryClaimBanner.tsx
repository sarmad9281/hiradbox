import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useAuth } from '../lib/auth-hooks';
import { useToast } from '../lib/toast-hooks';
import { Alert, TextField } from './ui';

interface AccessStatus {
  primaryConfigured: boolean;
  isPrimary: boolean;
  canClaim: boolean;
}

/**
 * بنر «تعیین حساب اصلی» برای دیتابیسی که از قبل کاربر دارد و در آن هنوز
 * حساب اصلی مشخص نشده است. بعد از تعیین، این بنر هرگز نمایش داده نمی‌شود.
 */
export function PrimaryClaimBanner() {
  const { user, refresh } = useAuth();
  const { data, reload } = useApi<AccessStatus>(user ? '/access/status' : null);
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data || data.primaryConfigured || !data.canClaim) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api.post('/access/claim', { password });
      toast.success('این حساب به عنوان حساب اصلی تعیین شد.');
      await refresh();
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors.password ?? err.message) : 'تعیین حساب اصلی ناموفق بود.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="card">
      <Alert kind="info">
        برای این سامانه هنوز «حساب اصلی» تعیین نشده است. حساب اصلی همه دسترسی‌ها را دارد و مجوزهایش قابل گرفتن نیست.
        برای ادامه، رمز عبور خودتان را وارد کنید تا این حساب به عنوان حساب اصلی تعیین شود.
      </Alert>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <form onSubmit={submit} noValidate>
        <TextField
          label="رمز عبور برای تأیید"
          type="password"
          value={password}
          onChange={setPassword}
          dir="ltr"
          required
          hint="این عملیات فقط یک بار امکان‌پذیر است."
        />
        <button type="submit" className="btn btn--primary" disabled={pending}>
          {pending ? 'در حال ثبت…' : 'تعیین این حساب به عنوان حساب اصلی'}
        </button>
      </form>
    </div>
  );
}
