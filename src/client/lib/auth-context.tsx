import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SessionUser } from '../../shared/types';
import type { MeResponse } from '../../shared/api-types';
import { ApiError, apiRequest, setCsrfToken } from './api';
import { AuthContext } from './auth-session';

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  setupRequired: boolean;
  login: (username: string, password: string) => Promise<void>;
  setup: (fullName: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);

  const load = useCallback(async () => {
    try {
      const me = await apiRequest<MeResponse>('/auth/me', {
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
          const status = await apiRequest<{ setupRequired: boolean }>('/auth/setup/status');
          setSetupRequired(status.setupRequired);
        } catch {
          setSetupRequired(false);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // بارگذاری نشست یک عملیات شبکه‌ای است؛ setState فقط پس از پاسخ سرور اجرا می‌شود
    const run = async () => {
      await load();
    };
    void run();
  }, [load]);

  const login = useCallback(async (username: string, password: string) => {
    const data = await apiRequest<{ user: SessionUser; csrfToken: string }>('/auth/login', {
      method: 'POST',
      body: { username, password },
    });
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    setSetupRequired(false);
  }, []);

  const setup = useCallback(async (fullName: string, username: string, password: string) => {
    const data = await apiRequest<{ user: SessionUser; csrfToken: string }>('/auth/setup', {
      method: 'POST',
      body: { fullName, username, password },
    });
    setCsrfToken(data.csrfToken);
    setUser(data.user);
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
    () => ({ user, loading, setupRequired, login, setup, logout, refresh: load }),
    [user, loading, setupRequired, login, setup, logout, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
