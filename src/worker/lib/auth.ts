import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env, AuthContext } from '../types';
import { forbidden, unauthorized } from '../../shared/errors';
import { hmacHex, nowIso, randomHex, timingSafeEqual, uuid } from './util';
import type { Role, SessionUser } from '../../shared/types';

export const SESSION_COOKIE = 'hb_session';
export const CSRF_HEADER = 'x-csrf-token';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // ۱۲ ساعت

export interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  csrf_token: string;
  expires_at: string;
  username: string;
  full_name: string;
  role: Role;
  is_primary: number;
  permissions: string | null;
  active: number;
}

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

export function getSessionSecret(c: Context<AppEnv>): string {
  const secret = c.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    // در محیط production نبود راز یک خطای پیکربندی است؛ به جای حدس‌زدن، خطا می‌دهیم.
    throw new Error('SESSION_SECRET تنظیم نشده است. آن را به‌صورت secret در Worker تعریف کنید.');
  }
  return secret;
}

/** توکن کوکی را با HMAC امضا می‌کند تا حتی در صورت لو رفتن دیتابیس، توکن قابل جعل نباشد. */
export async function signSessionToken(secret: string, rawToken: string): Promise<string> {
  return hmacHex(secret, rawToken);
}

export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'Strict' as const,
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export async function createSession(
  c: Context<AppEnv>,
  userId: string,
): Promise<{ token: string; csrfToken: string; expiresAt: string }> {
  const secret = getSessionSecret(c);
  const rawToken = randomHex(32);
  const tokenHash = await signSessionToken(secret, rawToken);
  const csrfToken = randomHex(24);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const userAgent = c.req.header('user-agent') ?? null;

  await c.env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, csrf_token, user_agent, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(uuid(), userId, tokenHash, csrfToken, userAgent, nowIso(), expiresAt, nowIso())
    .run();

  return { token: rawToken, csrfToken, expiresAt };
}

export async function setSessionCookie(c: Context<AppEnv>, token: string, secure: boolean): Promise<void> {
  setCookie(c, SESSION_COOKIE, token, sessionCookieOptions(secure));
}

export async function clearSessionCookie(c: Context<AppEnv>, secure: boolean): Promise<void> {
  const { httpOnly, sameSite, path } = sessionCookieOptions(secure);
  deleteCookie(c, SESSION_COOKIE, { httpOnly, sameSite, path });
}

export interface ResolvedSession {
  session: SessionRow;
  user: SessionUser;
  csrfToken: string;
}

/** نشست فعلی را از کوکی می‌خواند و اعتبار آن را بررسی می‌کند. */
export async function resolveSession(c: Context<AppEnv>): Promise<ResolvedSession | null> {
  const rawToken = getCookie(c, SESSION_COOKIE);
  if (!rawToken) return null;
  const secret = getSessionSecret(c);
  const tokenHash = await signSessionToken(secret, rawToken);

  const row = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.token_hash, s.csrf_token, s.expires_at,
            u.username, u.full_name, u.role, u.is_primary, u.permissions, u.active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<SessionRow>();

  if (!row) return null;
  if (!timingSafeEqual(row.token_hash, tokenHash)) return null;
  if (row.active !== 1) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(row.id).run();
    return null;
  }

  // به‌روزرسانی سبک آخرین بازدید (حداکثر یک بار در هر ۵ دقیقه برای کاهش نوشتن)
  await c.env.DB.prepare(
    `UPDATE sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?`,
  )
    .bind(nowIso(), row.id, new Date(Date.now() - 5 * 60 * 1000).toISOString())
    .run();

  return {
    session: row,
    csrfToken: row.csrf_token,
    user: {
      id: row.user_id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      isPrimary: row.is_primary === 1,
      // مقدار خام؛ index.ts آن را با مجوزهای مؤثر جایگزین می‌کند
      permissions: [],
    },
  };
}

/** همه APIهای تغییردهنده باید هدر CSRF معتبر داشته باشند. */
export function verifyCsrf(c: Context<AppEnv>, csrfToken: string): void {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const provided = c.req.header(CSRF_HEADER) ?? '';
  if (!provided || !timingSafeEqual(provided, csrfToken)) {
    throw forbidden('توکن امنیتی درخواست معتبر نیست. صفحه را دوباره بارگذاری کنید.');
  }
}

export function requireAdmin(auth: AuthContext): void {
  if (auth.user.role !== 'admin') {
    throw forbidden('این عملیات فقط برای مدیر مجاز است.');
  }
}

export function requireUser(c: Context<AppEnv>): AuthContext {
  const auth = c.get('auth');
  if (!auth) throw unauthorized();
  return auth;
}
