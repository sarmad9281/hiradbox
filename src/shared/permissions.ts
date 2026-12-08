/**
 * مدل «حساب اصلی» و «کنترل دسترسی».
 *
 * نقش‌ها همان `admin` و `staff` باقی می‌مانند. حساب اصلی نقش جدید نیست؛ یک مشخصه
 * روی کاربر است که همیشه همه مجوزها را دارد و مجوزهایش قابل گرفتن نیست.
 *
 * اصطلاحات قابل نمایش در رابط کاربری فقط این‌ها هستند:
 * «حساب اصلی»، «کنترل دسترسی»، «مدیریت کاربران».
 */

export type PermissionKey =
  | 'users.view'
  | 'users.manage'
  | 'access.manage'
  | 'settings.edit'
  | 'rates.manage'
  | 'customers.manage'
  | 'quotes.create'
  | 'quotes.finalize'
  | 'quotes.cancel'
  | 'audit.view';

export interface PermissionDefinition {
  key: PermissionKey;
  /** برچسب فارسی برای نمایش در صفحه کنترل دسترسی */
  label: string;
  group: string;
  description: string;
}

/** فهرست ثابت مجوزها؛ ترتیب همین آرایه در رابط کاربری حفظ می‌شود. */
export const PERMISSIONS: PermissionDefinition[] = [
  {
    key: 'users.view',
    label: 'مشاهده کاربران',
    group: 'مدیریت کاربران',
    description: 'دیدن فهرست کاربران و وضعیت فعال/غیرفعال آن‌ها.',
  },
  {
    key: 'users.manage',
    label: 'ساخت و ویرایش کاربران',
    group: 'مدیریت کاربران',
    description: 'ساخت کاربر، تغییر نقش، غیرفعال‌سازی و بازنشانی رمز عبور.',
  },
  {
    key: 'access.manage',
    label: 'کنترل دسترسی مدیران',
    group: 'مدیریت کاربران',
    description: 'دادن یا گرفتن مجوزهای مدیران و تعیین حساب اصلی.',
  },
  {
    key: 'settings.edit',
    label: 'ویرایش تنظیمات',
    group: 'تنظیمات و نرخ‌ها',
    description: 'تغییر ثابت‌های فرمول، سود/مالیات پیش‌فرض و سربرگ شرکت.',
  },
  {
    key: 'rates.manage',
    label: 'مدیریت نرخ‌ها',
    group: 'تنظیمات و نرخ‌ها',
    description: 'ثبت و نسخه‌گذاری نرخ مقوا و روکش.',
  },
  {
    key: 'customers.manage',
    label: 'مدیریت مشتریان',
    group: 'عملیات روزانه',
    description: 'ساخت و ویرایش اطلاعات مشتریان.',
  },
  {
    key: 'quotes.create',
    label: 'ثبت استعلام',
    group: 'عملیات روزانه',
    description: 'ساخت و ویرایش پیش‌نویس استعلام.',
  },
  {
    key: 'quotes.finalize',
    label: 'نهایی‌سازی استعلام',
    group: 'عملیات روزانه',
    description: 'تبدیل پیش‌نویس به استعلام نهایی و صدور پیش‌فاکتور.',
  },
  {
    key: 'quotes.cancel',
    label: 'لغو استعلام',
    group: 'عملیات روزانه',
    description: 'لغو استعلام نهایی‌شده.',
  },
  {
    key: 'audit.view',
    label: 'مشاهده گزارش فعالیت‌ها',
    group: 'نظارت',
    description: 'دیدن فهرست فعالیت‌های کاربران و تغییرات حساس.',
  },
];

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSIONS.map((permission) => permission.key);

/** مجوزهایی که یک مدیر معمولی به‌طور پیش‌فرض دارد (بدون کنترل دسترسی و ویرایش تنظیمات). */
export const DEFAULT_ADMIN_PERMISSIONS: PermissionKey[] = [
  'users.view',
  'users.manage',
  'rates.manage',
  'customers.manage',
  'quotes.create',
  'quotes.finalize',
  'quotes.cancel',
  'audit.view',
];

/** مجوزهایی که هرگز نباید از حساب اصلی گرفته شوند. */
export const PRIMARY_PROTECTED_PERMISSIONS: PermissionKey[] = ALL_PERMISSIONS;

export const PERMISSION_KEYS = new Set<string>(ALL_PERMISSIONS);

export function isPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_KEYS.has(value);
}

/**
 * مجوزهای مؤثر یک کاربر.
 * - حساب اصلی: همیشه همه مجوزها (مستقل از محتوای ستون permissions).
 * - کارمند: هیچ مجوز مدیریتی؛ فقط کارهای روزانه.
 * - مدیر: همان چیزی که در ستون permissions ذخیره شده و با فهرست مجاز هم‌خوان شده است.
 */
export function effectivePermissions(user: {
  role: string;
  isPrimary?: boolean;
  permissions?: string[] | null;
}): PermissionKey[] {
  if (user.isPrimary) return [...ALL_PERMISSIONS];
  if (user.role !== 'admin') return ['quotes.create', 'customers.manage'];
  const stored = (user.permissions ?? []).filter(isPermissionKey);
  return ALL_PERMISSIONS.filter((key) => stored.includes(key));
}

export function hasPermission(
  user: { role: string; isPrimary?: boolean; permissions?: string[] | null },
  permission: PermissionKey,
): boolean {
  if (user.isPrimary) return true;
  if (user.role !== 'admin') {
    return permission === 'quotes.create' || permission === 'customers.manage';
  }
  return effectivePermissions(user).includes(permission);
}

/** فقط برای نمایش: فهرست مجوزهای قابل تغییر برای یک مدیر. */
export function assignablePermissions(): PermissionDefinition[] {
  return PERMISSIONS;
}
