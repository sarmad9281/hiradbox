import { createContext } from 'react';
import type { SessionUser } from '../../shared/types';
import type { PackageFlags } from '../../shared/packages';
import type { ConnectionErrorInfo } from './load-error';

/** مقدار context نشست کاربر؛ جدا از Provider نگه داشته می‌شود تا Fast Refresh سالم بماند */
export interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  /** علت دقیق خطای ارتباطِ بررسی نشست (عنوان+متن فارسی)؛ null یعنی مشکلی نیست */
  connectionError: ConnectionErrorInfo | null;
  setupRequired: boolean;
  /**
   * پکیج‌های مؤثر برای کاربر جاری؛ برای حساب اصلی همیشه همه فعال است (مالک با
   * هیچ پکیجی محدود نمی‌شود) و برای بقیه از تنظیمات خوانده می‌شود.
   */
  packages: PackageFlags;
  /** بارگذاری دوباره وضعیت پکیج‌ها از تنظیمات (بعد از ذخیره تنظیمات در حساب اصلی) */
  reloadPackages: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  setup: (fullName: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
