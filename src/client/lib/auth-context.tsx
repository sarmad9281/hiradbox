import { sessionRequest } from './session-request';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { AppSettings, SessionUser } from '../../shared/types';
import { normalizePackageFlags, type PackageFlags } from '../../shared/packages';
import type { MeResponse } from '../../shared/api-types';
import { ApiError, apiRequest, setCsrfToken } from './api';
import { AuthContext } from './auth-session';
import type { AuthContextValue } from './auth-session';
import { classifyLoadError, LOAD_ERRORS } from './load-error';
import type { ConnectionErrorInfo } from './load-error';

const ALL_PACKAGES: PackageFlags = { base: true, customer: true, invoice: true, business: true, professional: true };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [packages, setPackages] = useState<PackageFlags>(ALL_PACKAGES);
  // حساب اصلی با هیچ پکیجی محدود نمی‌شود؛ همیشه همه بخش‌ها برایش باز است.
  const primaryRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<ConnectionErrorInfo | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);

  /**
   * وضعیت پکیج‌ها از تنظیمات خوانده می‌شود تا منو و صفحه‌ها برای نمایش دمو
   * به مشتری طبق پکیج فعال چیده شوند. خطا در خواندن، مانع ورود نیست و
   * پیش‌فرض «همه فعال» می‌ماند.
   */
  const loadPackages = useCallback(async () => {
    if (primaryRef.current) {
      setPackages(ALL_PACKAGES);
      return;
    }
    try {
      const settings = await apiRequest<AppSettings>('/settings');
      setPackages(
        normalizePackageFlags({
          customer: settings.packageCustomerEnabled !== false,
          invoice: settings.packageInvoiceEnabled !== false,
          business: settings.packageBusinessEnabled !== false,
          professional: settings.packageProfessionalEnabled !== false,
        }),
      );
    } catch {
      setPackages(ALL_PACKAGES);
    }
  }, []);

  /**
   * initial=false برای «تلاش دوباره» است: صفحهٔ جاری (و فرم پرکردهٔ کاربر) حفظ می‌شود
   * و فقط درخواست دوباره انجام می‌شود. چرخش بارگذاری فقط در بارگذاری اولیه است.
   */
  const load = useCallback(async (initial = true) => {
    if (initial) setLoading(true);
    setConnectionError(null);
    try {
      const me = await sessionRequest<MeResponse>('/auth/me');
      primaryRef.current = me.user.isPrimary;
      setUser(me.user);
      setCsrfToken(me.csrfToken);
      setSetupRequired(false);
      await loadPackages();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHORIZED') {
        primaryRef.current = false;
        setUser(null);
        setCsrfToken(null);
        setPackages(ALL_PACKAGES);
        try {
          const status = await sessionRequest<{ setupRequired: boolean }>('/auth/setup/status');
          setSetupRequired(status.setupRequired);
        } catch {
          setSetupRequired(false);
          // auth/me پاسخ داده است؛ این خطا قطع ارتباط نیست و نباید چنین عنوانی بگیرد.
          setConnectionError(LOAD_ERRORS.setupStatus);
        }
      } else {
        // Do not leave users staring at an endless spinner when the network or API stalls.
        setConnectionError(classifyLoadError(error, error instanceof DOMException && error.name === 'TimeoutError'));
      }
    } finally {
      setLoading(false);
    }
  }, [loadPackages]);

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
    primaryRef.current = data.user.isPrimary;
    setUser(data.user);
    setConnectionError(null);
    setSetupRequired(false);
    await loadPackages();
  }, [loadPackages]);

  const setup = useCallback(async (fullName: string, username: string, password: string) => {
    setConnectionError(null);
    const data = await apiRequest<{ user: SessionUser; csrfToken: string }>('/auth/setup', {
      method: 'POST',
      body: { fullName, username, password },
    });
    setCsrfToken(data.csrfToken);
    primaryRef.current = data.user.isPrimary;
    setUser(data.user);
    setConnectionError(null);
    setSetupRequired(false);
    await loadPackages();
  }, [loadPackages]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // خروج محلی در هر صورت انجام می‌شود
    }
    setCsrfToken(null);
    primaryRef.current = false;
    setUser(null);
    setPackages(ALL_PACKAGES);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      connectionError,
      setupRequired,
      packages,
      reloadPackages: loadPackages,
      login,
      setup,
      logout,
      // تلاش مجدد بی‌صداست تا فرم ورود از بین نرود
      refresh: () => load(false),
    }),
    [user, loading, connectionError, setupRequired, packages, loadPackages, login, setup, logout, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
