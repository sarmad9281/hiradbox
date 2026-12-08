import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest } from './api';

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  fieldErrors: Record<string, string>;
  reload: () => void;
  setData: (value: T | null) => void;
}

/** دریافت داده از API با مدیریت حالت‌های loading / error / empty */
export function useApi<T>(path: string | null, deps: unknown[] = []): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(path !== null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [nonce, setNonce] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    if (path === null) return;
    const current = (requestId.current += 1);
    const controller = new AbortController();

    // بارگذاری درخواست، یک عملیات غیرهمگام است؛ state فقط پس از پاسخ تغییر می‌کند
    const load = async () => {
      setLoading(true);
      setError(null);
      setFieldErrors({});

      try {
        const result = await apiRequest<T>(path, { signal: controller.signal });
        if (requestId.current === current) setData(result);
      } catch (err: unknown) {
        if (requestId.current !== current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError) {
          setError(err.message);
          setFieldErrors(err.fieldErrors);
        } else {
          setError('خطای غیرمنتظره‌ای رخ داد.');
        }
      } finally {
        if (requestId.current === current) setLoading(false);
      }
    };

    void load();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce, ...deps]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  // وقتی مسیری درخواست نشود، وضعیت خالی و بدون بارگذاری است
  const isIdle = path === null;
  return {
    data: isIdle ? null : data,
    loading: isIdle ? false : loading,
    error: isIdle ? null : error,
    fieldErrors: isIdle ? {} : fieldErrors,
    reload,
    setData,
  };
}

/** ارسال درخواست با مدیریت وضعیت ارسال و خطا */
export function useMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const run = useCallback(
    async (args: TArgs): Promise<TResult | null> => {
      setPending(true);
      setError(null);
      setFieldErrors({});
      try {
        const result = await fn(args);
        return result;
      } catch (err) {
        if (err instanceof ApiError) {
          setError(err.message);
          setFieldErrors(err.fieldErrors);
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError('خطای غیرمنتظره‌ای رخ داد.');
        }
        return null;
      } finally {
        setPending(false);
      }
    },
    [fn],
  );

  return { run, pending, error, fieldErrors, reset: () => { setError(null); setFieldErrors({}); } };
}
