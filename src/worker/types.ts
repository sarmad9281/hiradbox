import type { Role, SessionUser } from '../shared/types';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** راز امضای توکن نشست (حداقل ۳۲ کاراکتر). در production به صورت secret تنظیم می‌شود. */
  SESSION_SECRET?: string;
  /** محیط اجرا: development | production */
  ENVIRONMENT?: string;
}

export interface AuthContext {
  user: SessionUser;
  sessionId: string;
  csrfToken: string;
}

export function isAdmin(ctx: AuthContext): boolean {
  return ctx.user.role === ('admin' satisfies Role);
}
