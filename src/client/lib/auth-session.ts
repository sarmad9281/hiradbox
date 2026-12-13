import { createContext } from 'react';
import type { SessionUser } from '../../shared/types';

/** مقدار context نشست کاربر؛ جدا از Provider نگه داشته می‌شود تا Fast Refresh سالم بماند */
export interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  connectionError: boolean;
  setupRequired: boolean;
  login: (username: string, password: string) => Promise<void>;
  setup: (fullName: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
