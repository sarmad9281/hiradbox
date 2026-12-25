/**
 * مدل «حساب اصلی» و «کنترل دسترسی».
 *
 * نقش‌ها همان `admin` و `staff` باقی می‌مانند. حساب اصلی نقش جدید نیست؛ یک مشخصه
 * روی کاربر است که همیشه همه مجوزها را دارد و مجوزهایش قابل گرفتن نیست.
 *
 * نکته: «کنترل دسترسی» مجوز قابل واگذاری نیست و فقط به حساب اصلی تعلق دارد.
 *
 * اصطلاحات قابل نمایش در رابط کاربری فقط این‌ها هستند:
 * «حساب اصلی»، «کنترل دسترسی»، «مدیریت کاربران».
 */

export type PermissionKey =
  | 'manage_users'
  | 'view_customers'
  | 'manage_customers'
  | 'view_rates'
  | 'manage_rates'
  | 'view_quotes'
  | 'create_quotes'
  | 'edit_drafts'
  | 'finalize_quotes'
  | 'cancel_quotes'
  | 'delete_quotes'
  | 'print_customer_quote'
  | 'view_workshop_analysis'
  | 'view_audit'
  | 'manage_settings';

export interface PermissionDefinition {
  key: PermissionKey;
  /** برچسب فارسی برای نمایش در صفحه کنترل دسترسی */
  label: string;
  group: string;
  description: string;
}

/** فهرست ثابت ۱۵ مجوز؛ ترتیب همین آرایه در رابط کاربری حفظ می‌شود. */
export const PERMISSIONS: PermissionDefinition[] = [
  {
    key: 'manage_users',
    label: 'مدیریت کاربران',
    group: 'مدیریت کاربران',
    description: 'دیدن و ساخت کاربران کارمند. مدیران و حساب اصلی در این دسترسی دیده نمی‌شوند.',
  },
  {
    key: 'view_customers',
    label: 'مشاهده مشتریان',
    group: 'مشتریان',
    description: 'دیدن فهرست و مشخصات مشتریان.',
  },
  {
    key: 'manage_customers',
    label: 'مدیریت مشتریان',
    group: 'مشتریان',
    description: 'ساخت و ویرایش اطلاعات مشتریان.',
  },
  {
    key: 'view_rates',
    label: 'مشاهده نرخ‌ها',
    group: 'نرخ‌ها',
    description: 'دیدن نرخ‌های مقوا و روکش.',
  },
  {
    key: 'manage_rates',
    label: 'مدیریت نرخ‌ها',
    group: 'نرخ‌ها',
    description: 'ثبت، ویرایش، نسخه‌گذاری و فعال/غیرفعال‌کردن نرخ‌ها.',
  },
  {
    key: 'view_quotes',
    label: 'مشاهده استعلام‌ها',
    group: 'استعلام‌ها',
    description: 'دیدن فهرست و اطلاعات عمومی استعلام‌ها.',
  },
  {
    key: 'create_quotes',
    label: 'ثبت استعلام و پیش‌نمایش',
    group: 'استعلام‌ها',
    description: 'ساخت پیش‌نویس جدید و گرفتن پیش‌نمایش محاسبه.',
  },
  {
    key: 'edit_drafts',
    label: 'ویرایش پیش‌نویس',
    group: 'استعلام‌ها',
    description: 'ویرایش پیش‌نویس‌های ذخیره‌شده.',
  },
  {
    key: 'finalize_quotes',
    label: 'نهایی‌سازی استعلام',
    group: 'استعلام‌ها',
    description: 'تبدیل پیش‌نویس به استعلام نهایی و قفل‌کردن snapshot.',
  },
  {
    key: 'cancel_quotes',
    label: 'لغو استعلام',
    group: 'استعلام‌ها',
    description: 'لغو استعلام نهایی‌شده.',
  },
  {
    key: 'delete_quotes',
    label: 'حذف کامل استعلام',
    group: 'استعلام‌ها',
    description: 'حذف دائمی استعلام (پیش‌نویس یا نهایی)؛ قابل برگشت نیست و در گزارش فعالیت‌ها ثبت می‌شود.',
  },
  {
    key: 'print_customer_quote',
    label: 'چاپ پیش‌فاکتور مشتری',
    group: 'خروجی‌ها',
    description: 'دیدن و چاپ پیش‌فاکتور مشتری (بدون اطلاعات داخلی).',
  },
  {
    key: 'view_workshop_analysis',
    label: 'مشاهده تحلیل کارگاه',
    group: 'خروجی‌ها',
    description: 'دیدن برگه تحلیل کارگاه: نرخ‌ها، ریز هزینه‌ها، فرمول و نقشه چیدمان.',
  },
  {
    key: 'view_audit',
    label: 'مشاهده گزارش فعالیت‌ها',
    group: 'نظارت',
    description: 'دیدن فهرست فعالیت‌های کاربران و تغییرات حساس.',
  },
  {
    key: 'manage_settings',
    label: 'مدیریت تنظیمات',
    group: 'تنظیمات',
    description: 'تغییر نرخ کاغذ و سلفون، پلکان خرابی و چاپ، UV، ثابت‌های فرمول و سربرگ شرکت.',
  },
];

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSIONS.map((permission) => permission.key);

/**
 * مجوزی که مدیر تازه‌ساخته‌شده به‌طور پیش‌فرض ندارد.
 *
 * مدیر تازه همه مجوزها را دارد به‌جز `manage_users`؛ یعنی از ۱۵ مجوز، ۱۴ مجوز را
 * می‌گیرد. مدیریت کاربران فقط با واگذاری صریح حساب اصلی داده می‌شود.
 * «کنترل دسترسی» هم اصلاً مجوز نیست و فقط به حساب اصلی تعلق دارد.
 */
export const DEFAULT_ADMIN_EXCLUDED: PermissionKey[] = ['manage_users'];

/** مجوزهای پیش‌فرض مدیر تازه: دقیقاً ۱۴ مجوز (همه به‌جز `manage_users`)، با ترتیب رسمی فهرست. */
export const DEFAULT_ADMIN_PERMISSIONS: PermissionKey[] = ALL_PERMISSIONS.filter(
  (permission) => !DEFAULT_ADMIN_EXCLUDED.includes(permission),
);

/**
 * مجوزهای ثابت یک «کارمند» — دقیقاً هفت مجوز.
 *
 * کارمند کار روزمره (مشتریان، دیدن نرخ‌ها و ثبت/ویرایش پیش‌نویس و چاپ پیش‌فاکتور)
 * را انجام می‌دهد، ولی نهایی‌سازی و لغو استعلام، تحلیل کارگاه، تغییر نرخ‌ها،
 * تنظیمات، مدیریت کاربران و گزارش فعالیت‌ها برای او باز نیست.
 */
export const STAFF_PERMISSIONS: PermissionKey[] = [
  'view_customers',
  'manage_customers',
  'view_rates',
  'view_quotes',
  'create_quotes',
  'edit_drafts',
  'print_customer_quote',
];

const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export function isPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_SET.has(value);
}

/** حذف مقادیر ناشناخته و مرتب‌سازی بر اساس ترتیب رسمی فهرست. */
export function normalizePermissions(values: readonly string[] | null | undefined): PermissionKey[] {
  if (!values) return [];
  const set = new Set(values.filter(isPermissionKey));
  return ALL_PERMISSIONS.filter((key) => set.has(key));
}

/**
 * مجوزهای مؤثر یک کاربر.
 * - حساب اصلی: همیشه همه مجوزها (مستقل از محتوای ستون permissions).
 * - کارمند: فهرست ثابت STAFF_PERMISSIONS.
 * - مدیر: همان چیزی که در ستون permissions ذخیره شده و با فهرست مجاز هم‌خوان شده است.
 */
export function effectivePermissions(user: {
  role: string;
  isPrimary?: boolean;
  permissions?: string[] | null;
}): PermissionKey[] {
  if (user.isPrimary) return [...ALL_PERMISSIONS];
  if (user.role !== 'admin') return [...STAFF_PERMISSIONS];
  return normalizePermissions(user.permissions);
}

export function hasPermission(
  user: { role: string; isPrimary?: boolean; permissions?: string[] | null },
  permission: PermissionKey,
): boolean {
  return effectivePermissions(user).includes(permission);
}
