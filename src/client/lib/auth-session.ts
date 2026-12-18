import { createContext } from 'react';
import type { SessionUser } from '../../shared/types';
import type { ConnectionErrorInfo } from './load-error';

/** مقدار context نشست کاربر؛ جدا از Provider نگه داشته می‌شود تا Fast Refresh سالم بماند */
export interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  /** علت دقیق خطای ارتباطِ بررسی نشست (عنوان+متن فارسی)؛ null یعنی مشکلی نیست */
  connectionError: ConnectionErrorInfo | null;
  setupRequired: boolean;
  login: (username: string, password: string) => Promise<void>;
  setup: (fullName: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
