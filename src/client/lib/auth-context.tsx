import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SessionUser } from '../../shared/types';
import type { MeResponse } from '../../shared/api-types';
import { ApiError, apiRequest, setCsrfToken } from './api';
import { AuthContext } from './auth-session';
import type { AuthContextValue } from './auth-session';
import { classifyLoadError, LOAD_ERRORS } from './load-error';
import type { ConnectionErrorInfo } from './load-error';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<ConnectionErrorInfo | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);

  /**
   * initial=false برای «تلاش دوباره» است: صفحهٔ جاری (و فرم پرکردهٔ کاربر) حفظ می‌شود
   * و فقط درخواست دوباره انجام می‌شود. چرخش بارگذاری فقط در بارگذاری اولیه است.
   */
  const load = useCallback(async (initial = true) => {
    if (initial) setLoading(true);
    setConnectionError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12_000);

    try {
      const me = await apiRequest<MeResponse>('/auth/me', {
        signal: controller.signal,
        onUnauthorized: () => {
          setUser(null);
          setCsrfToken(null);
        },
      });
      setUser(me.user);
      setCsrfToken(me.csrfToken);
      setSetupRequired(false);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHORIZED') {
        setUser(null);
        setCsrfToken(null);
        try {
          const status = await apiRequest<{ setupRequired: boolean }>('/auth/setup/status', {
            signal: controller.signal,
          });
          setSetupRequired(status.setupRequired);
        } catch {
          setSetupRequired(false);
          // auth/me پاسخ داده است؛ این خطا قطع ارتباط نیست و نباید چنین عنوانی بگیرد.
          setConnectionError(LOAD_ERRORS.setupStatus);
        }
      } else {
        // Do not leave users staring at an endless spinner when the network or API stalls.
        setConnectionError(classifyLoadError(error, controller.signal.aborted));
      }
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // This is a network operation; state changes occur after its asynchronous boundary.
    const run = async () => {
      await load();
    };
    void run();
  }, [load]);

  const login = useCallback(async (username: string, password: string) => {
    setConnectionError(null);
    const data = await apiRequest<{ user: SessionUser; csrfToken: string }>('/auth/login', {
      method: 'POST',
      body: { username, password },
    });
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    setConnectionError(null);
    setSetupRequired(false);
  }, []);

  const setup = useCallback(async (fullName: string, username: string, password: string) => {
    setConnectionError(null);
    const data = await apiRequest<{ user: SessionUser; csrfToken: string }>('/auth/setup', {
      method: 'POST',
      body: { fullName, username, password },
    });
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    setConnectionError(null);
    setSetupRequired(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // خروج محلی در هر صورت انجام می‌شود
    }
    setCsrfToken(null);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      connectionError,
      setupRequired,
      login,
      setup,
      logout,
      // تلاش مجدد بی‌صداست تا فرم ورود از بین نرود
      refresh: () => load(false),
    }),
    [user, loading, connectionError, setupRequired, login, setup, logout, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
