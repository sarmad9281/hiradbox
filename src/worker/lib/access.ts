import type { AuthContext, Env } from '../types';
import type { Context } from 'hono';
import { forbidden } from '../../shared/errors';
import {
  ALL_PERMISSIONS,
  effectivePermissions,
  hasPermission,
  normalizePermissions,
  type PermissionKey,
} from '../../shared/permissions';
import type { SessionUser } from '../../shared/types';

/**
 * بازخوانی وضعیت دسترسی از دیتابیس.
 *
 * نشست فقط شناسه کاربر را نگه می‌دارد و مجوزها در هر درخواست از دیتابیس خوانده
 * می‌شوند؛ بنابراین گرفتن دسترسی از یک مدیر، بدون نیاز به خروج او، فوراً اثر می‌کند.
 */
export async function loadUserAccess(
  db: D1Database,
  userId: string,
): Promise<{ isPrimary: boolean; role: string; permissions: PermissionKey[] } | null> {
  const row = await db
    .prepare('SELECT role, is_primary, permissions FROM users WHERE id = ?')
    .bind(userId)
    .first<{ role: string; is_primary: number; permissions: string | null }>();
  if (!row) return null;

  const isPrimary = row.is_primary === 1;
  const stored = parseStoredPermissions(row.permissions);
  return {
    isPrimary,
    role: row.role,
    permissions: effectivePermissions({ role: row.role, isPrimary, permissions: stored }),
  };
}

export function parseStoredPermissions(raw: string | null): PermissionKey[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizePermissions(parsed.filter((value): value is string => typeof value === 'string'));
  } catch {
    return [];
  }
}

export function serializePermissions(permissions: readonly PermissionKey[]): string {
  return JSON.stringify(normalizePermissions(permissions));
}

/** AuthContext را با مجوزهای مؤثر کامل می‌کند. */
export function withAccess(
  auth: AuthContext,
  access: { isPrimary: boolean; permissions: PermissionKey[] },
): AuthContext {
  return {
    ...auth,
    user: { ...auth.user, isPrimary: access.isPrimary, permissions: access.permissions } as SessionUser,
  };
}

/** بررسی مجوز روی AuthContext جاری؛ در صورت نبود مجوز خطای ۴۰۳ فارسی می‌دهد. */
export function requirePermission(auth: AuthContext, permission: PermissionKey): AuthContext {
  if (!hasPermission(auth.user, permission)) {
    throw forbidden(messageFor(permission));
  }
  return auth;
}

/** فقط حساب اصلی (کنترل دسترسی مجوز واگذاری‌شدنی نیست). */
export function requirePrimary(auth: AuthContext): AuthContext {
  if (!auth.user.isPrimary) {
    throw forbidden('کنترل دسترسی فقط برای حساب اصلی در دسترس است.');
  }
  return auth;
}

/** نسخه‌ای که مستقیماً روی Context کار می‌کند. */
export function requirePermissionOn(c: Context<{ Bindings: Env; Variables: { auth: AuthContext } }>, permission: PermissionKey): AuthContext {
  return requirePermission(c.get('auth'), permission);
}

function messageFor(permission: PermissionKey): string {
  const messages: Record<PermissionKey, string> = {
    manage_users: 'مدیریت کاربران برای شما مجاز نشده است.',
    view_customers: 'مشاهده مشتریان برای شما مجاز نشده است.',
    manage_customers: 'ساخت و ویرایش مشتریان برای شما مجاز نشده است.',
    view_rates: 'مشاهده نرخ‌ها برای شما مجاز نشده است.',
    manage_rates: 'تغییر نرخ‌ها برای شما مجاز نشده است.',
    view_quotes: 'مشاهده استعلام‌ها برای شما مجاز نشده است.',
    create_quotes: 'ثبت استعلام جدید برای شما مجاز نشده است.',
    edit_drafts: 'ویرایش پیش‌نویس برای شما مجاز نشده است.',
    finalize_quotes: 'نهایی‌سازی استعلام برای شما مجاز نشده است.',
    cancel_quotes: 'لغو استعلام برای شما مجاز نشده است.',
  delete_quotes: 'حذف استعلام برای شما مجاز نشده است.',
    print_customer_quote: 'چاپ پیش‌فاکتور مشتری برای شما مجاز نشده است.',
    view_workshop_analysis: 'مشاهده تحلیل کارگاه برای شما مجاز نشده است.',
    view_audit: 'مشاهده گزارش فعالیت‌ها برای شما مجاز نشده است.',
    manage_settings: 'ویرایش تنظیمات برای شما مجاز نشده است.',
  };
  return messages[permission] ?? 'شما مجوز انجام این عملیات را ندارید.';
}

/** تعداد حساب‌های اصلی فعال (برای قواعد ایمنی). */
export async function countActivePrimaries(db: D1Database, excludeId?: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM users WHERE is_primary = 1 AND active = 1${excludeId ? ' AND id <> ?' : ''}`,
    )
    .bind(...(excludeId ? [excludeId] : []))
    .first<{ count: number }>();
  return row?.count ?? 0;
}

/** تعداد حساب‌های اصلی (فعال یا غیرفعال) — برای قاعده «فقط یک حساب اصلی». */
export async function countPrimaries(db: D1Database, excludeId?: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS count FROM users WHERE is_primary = 1${excludeId ? ' AND id <> ?' : ''}`)
    .bind(...(excludeId ? [excludeId] : []))
    .first<{ count: number }>();
  return row?.count ?? 0;
}

export { ALL_PERMISSIONS };
