import type { AuthContext } from '../types';
import { forbidden } from '../../shared/errors';
import {
  ALL_PERMISSIONS,
  effectivePermissions,
  hasPermission,
  isPermissionKey,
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
  const user = { role: row.role, isPrimary, permissions: stored };
  return { isPrimary, role: row.role, permissions: user.isPrimary ? [...ALL_PERMISSIONS] : effectivePermissions(user) };
}

export function parseStoredPermissions(raw: string | null): PermissionKey[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is PermissionKey => typeof value === 'string' && isPermissionKey(value));
  } catch {
    return [];
  }
}

export function serializePermissions(permissions: PermissionKey[]): string {
  const unique = ALL_PERMISSIONS.filter((key) => permissions.includes(key));
  return JSON.stringify(unique);
}

/** AuthContext را با مجوزهای مؤثر کامل می‌کند. */
export function withAccess(auth: AuthContext, access: { isPrimary: boolean; permissions: PermissionKey[] }): AuthContext {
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

function messageFor(permission: PermissionKey): string {
  switch (permission) {
    case 'access.manage':
      return 'کنترل دسترسی فقط برای حساب اصلی در دسترس است.';
    case 'users.manage':
      return 'ساخت و ویرایش کاربران برای شما مجاز نشده است.';
    case 'users.view':
      return 'مشاهده کاربران برای شما مجاز نشده است.';
    case 'settings.edit':
      return 'ویرایش تنظیمات فقط با مجوز مدیر و پس از واگذاری دسترسی ممکن است.';
    case 'audit.view':
      return 'مشاهده گزارش فعالیت‌ها برای شما مجاز نشده است.';
    default:
      return 'شما مجوز انجام این عملیات را ندارید.';
  }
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
