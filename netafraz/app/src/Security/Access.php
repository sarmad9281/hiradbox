<?php
/**
 * کنترل دسترسی — معادل دقیق src/worker/lib/access.ts
 * مجوزها در هر درخواست از DB خوانده می‌شوند تا تغییر دسترسی فوراً اثر کند.
 */
declare(strict_types=1);

namespace HiradBox\Security;

use HiradBox\AppError;
use HiradBox\Db;
use HiradBox\Support\Permissions;

final class Access
{
    public function __construct(private readonly Db $db)
    {
    }

    /** @return array{isPrimary:bool,role:string,permissions:list<string>}|null */
    public function loadUserAccess(string $userId): ?array
    {
        $row = $this->db->first(
            'SELECT role, is_primary, permissions FROM users WHERE id = ?',
            [$userId],
        );
        if ($row === null) {
            return null;
        }
        $isPrimary = (int) $row['is_primary'] === 1;
        $stored = self::parseStoredPermissions($row['permissions'] ?? null);
        return [
            'isPrimary' => $isPrimary,
            'role' => (string) $row['role'],
            'permissions' => Permissions::effective([
                'role' => (string) $row['role'],
                'isPrimary' => $isPrimary,
                'permissions' => $stored,
            ]),
        ];
    }

    /** @return list<string> */
    public static function parseStoredPermissions(mixed $raw): array
    {
        if (!is_string($raw) || $raw === '') {
            return [];
        }
        $parsed = json_decode($raw, true);
        if (!is_array($parsed)) {
            return [];
        }
        return Permissions::normalize($parsed);
    }

    /** @param list<string> $permissions */
    public static function serializePermissions(array $permissions): string
    {
        return json_encode(Permissions::normalize($permissions), JSON_UNESCAPED_UNICODE);
    }

    /** AuthContext را با مجوزهای مؤثر کامل می‌کند (منبع: withAccess) */
    public static function withAccess(array $auth, array $access): array
    {
        $auth['user']['isPrimary'] = $access['isPrimary'];
        $auth['user']['permissions'] = $access['permissions'];
        return $auth;
    }

    /** بررسی مجوز؛ در صورت نبود، خطای ۴۰۳ با متن فارسی همان مجوز */
    public static function requirePermission(array $auth, string $permission): array
    {
        if (!Permissions::has($auth['user'], $permission)) {
            throw new AppError('FORBIDDEN', self::messageFor($permission), 403);
        }
        return $auth;
    }

    /** فقط حساب اصلی (کنترل دسترسی مجوز واگذاری‌شدنی نیست) */
    public static function requirePrimary(array $auth): array
    {
        if (empty($auth['user']['isPrimary'])) {
            throw new AppError('FORBIDDEN', 'کنترل دسترسی فقط برای حساب اصلی در دسترس است.', 403);
        }
        return $auth;
    }

    public static function messageFor(string $permission): string
    {
        $messages = [
            'manage_users' => 'مدیریت کاربران برای شما مجاز نشده است.',
            'view_customers' => 'مشاهده مشتریان برای شما مجاز نشده است.',
            'manage_customers' => 'ساخت و ویرایش مشتریان برای شما مجاز نشده است.',
            'view_rates' => 'مشاهده نرخ‌ها برای شما مجاز نشده است.',
            'manage_rates' => 'تغییر نرخ‌ها برای شما مجاز نشده است.',
            'view_quotes' => 'مشاهده استعلام‌ها برای شما مجاز نشده است.',
            'create_quotes' => 'ثبت استعلام جدید برای شما مجاز نشده است.',
            'edit_drafts' => 'ویرایش پیش‌نویس برای شما مجاز نشده است.',
            'finalize_quotes' => 'نهایی‌سازی استعلام برای شما مجاز نشده است.',
            'cancel_quotes' => 'لغو استعلام برای شما مجاز نشده است.',
            'delete_quotes' => 'حذف استعلام برای شما مجاز نشده است.',
            'print_customer_quote' => 'چاپ پیش‌فاکتور مشتری برای شما مجاز نشده است.',
            'view_workshop_analysis' => 'مشاهده تحلیل کارگاه برای شما مجاز نشده است.',
            'view_audit' => 'مشاهده گزارش فعالیت‌ها برای شما مجاز نشده است.',
            'manage_settings' => 'ویرایش تنظیمات برای شما مجاز نشده است.',
        ];
        return $messages[$permission] ?? 'شما مجوز انجام این عملیات را ندارید.';
    }

    /** تعداد حساب‌های اصلی فعال (برای قواعد ایمنی) */
    public function countActivePrimaries(?string $excludeId = null): int
    {
        $sql = 'SELECT COUNT(*) AS count FROM users WHERE is_primary = 1 AND active = 1'
            . ($excludeId !== null ? ' AND id <> ?' : '');
        $params = $excludeId !== null ? [$excludeId] : [];
        $row = $this->db->first($sql, $params);
        return (int) ($row['count'] ?? 0);
    }

    /** تعداد حساب‌های اصلی (فعال یا غیرفعال) — برای قاعده «فقط یک حساب اصلی» */
    public function countPrimaries(?string $excludeId = null): int
    {
        $sql = 'SELECT COUNT(*) AS count FROM users WHERE is_primary = 1'
            . ($excludeId !== null ? ' AND id <> ?' : '');
        $params = $excludeId !== null ? [$excludeId] : [];
        $row = $this->db->first($sql, $params);
        return (int) ($row['count'] ?? 0);
    }
}
