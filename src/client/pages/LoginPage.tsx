import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth-hooks';
import { ApiError } from '../lib/api';
import { Alert, Spinner, TextField } from '../components/ui';

export default function LoginPage() {
  const { login, setupRequired, connectionError, refresh } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ورود ناموفق بود. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-card__logo" aria-hidden="true">
          هـ
        </div>
        <h1 className="auth-card__title">هیراد باکس</h1>
        <p className="auth-card__subtitle">سامانه داخلی ثبت استعلام و صدور پیش‌فاکتور</p>

        {connectionError ? (
          <Alert kind="error" title={connectionError.title}>
            {connectionError.detail}
            <button type="button" className="btn btn--ghost btn--sm mt-1" disabled={pending}
              onClick={async () => {
                setPending(true);
                try {
                  await refresh();
                } finally {
                  setPending(false);
                }
              }}>
              تلاش دوباره
            </button>
          </Alert>
        ) : null}

        {setupRequired ? (
          <Alert kind="info" title="راه‌اندازی اولیه">
            هیچ کاربری ثبت نشده است.{' '}
            <Link to="/setup">ساخت مدیر اولیه</Link>
          </Alert>
        ) : null}

        {error ? <Alert kind="error">{error}</Alert> : null}

        <form onSubmit={submit} noValidate>
          <TextField
            label="نام کاربری"
            value={username}
            onChange={setUsername}
            autoComplete="username"
            autoFocus
            required
            dir="ltr"
          />
          <TextField
            label="رمز عبور"
            value={password}
            onChange={setPassword}
            type="password"
            autoComplete="current-password"
            required
            dir="ltr"
          />
          <button type="submit" className="btn btn--primary btn--block mt-1" disabled={pending || !username || !password}>
            {pending ? <Spinner light /> : null}
            {pending ? 'در حال ورود…' : 'ورود'}
          </button>
        </form>

        <p className="tiny muted text-center mt-2" style={{ marginBottom: 0 }}>
          این سامانه داخلی است و ثبت‌نام عمومی ندارد.
        </p>
      </div>
    </div>
  );
}
