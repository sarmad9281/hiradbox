import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth-hooks';
import { ApiError, apiRequest } from '../lib/api';
import { Alert, Spinner, TextField } from '../components/ui';

export default function SetupPage() {
  const { setup, setupRequired } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [alreadyDone, setAlreadyDone] = useState(false);

  useEffect(() => {
    apiRequest<{ setupRequired: boolean }>('/auth/setup/status')
      .then((data) => setAlreadyDone(!data.setupRequired))
      .catch(() => setAlreadyDone(false));
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setFields({});
    if (password !== confirm) {
      setFields({ confirm: 'تکرار رمز عبور مطابقت ندارد.' });
      return;
    }
    setPending(true);
    try {
      await setup(fullName.trim(), username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fieldErrors);
      } else {
        setError('ساخت مدیر اولیه ناموفق بود.');
      }
    } finally {
      setPending(false);
    }
  };

  if (alreadyDone && !setupRequired) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1 className="auth-card__title">راه‌اندازی انجام شده است</h1>
          <p className="auth-card__subtitle">
            اولین مدیر قبلاً ساخته شده و صفحه راه‌اندازی غیرفعال شده است.
          </p>
          <Link to="/login" className="btn btn--primary btn--block">
            رفتن به صفحه ورود
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-card__logo" aria-hidden="true">
          هـ
        </div>
        <h1 className="auth-card__title">راه‌اندازی اولیه</h1>
        <p className="auth-card__subtitle">
          حساب مدیر اول را بسازید. پس از ساخت، این صفحه به‌صورت خودکار غیرفعال می‌شود.
        </p>

        {error ? <Alert kind="error">{error}</Alert> : null}

        <form onSubmit={submit} noValidate>
          <TextField
            label="نام و نام خانوادگی"
            value={fullName}
            onChange={setFullName}
            required
            error={fields.fullName}
            autoComplete="name"
            autoFocus
          />
          <TextField
            label="نام کاربری"
            value={username}
            onChange={setUsername}
            required
            error={fields.username}
            hint="حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط"
            dir="ltr"
            autoComplete="username"
          />
          <TextField
            label="رمز عبور"
            value={password}
            onChange={setPassword}
            type="password"
            required
            error={fields.password}
            hint="حداقل ۸ کاراکتر، شامل حرف و عدد"
            dir="ltr"
            autoComplete="new-password"
          />
          <TextField
            label="تکرار رمز عبور"
            value={confirm}
            onChange={setConfirm}
            type="password"
            required
            error={fields.confirm}
            dir="ltr"
            autoComplete="new-password"
          />
          <button
            type="submit"
            className="btn btn--primary btn--block mt-1"
            disabled={pending || !fullName || !username || !password || !confirm}
          >
            {pending ? <Spinner light /> : null}
            {pending ? 'در حال ساخت…' : 'ساخت مدیر و ورود'}
          </button>
        </form>
      </div>
    </div>
  );
}
