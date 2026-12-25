<?php
/**
 * مجوزها — معادل دقیق src/shared/permissions.ts
 * فهرست ثابت ۱۵ مجوز، ترتیب رسمی، پیش‌فرض‌ها و مؤثرسازی.
 */
declare(strict_types=1);

namespace HiradBox\Support;

final class Permissions
{
    /** ترتیب رسمی فهرست (همان ترتیب آرایه در منبع) */
    public const ALL = [
        'manage_users',
        'view_customers',
        'manage_customers',
        'view_rates',
        'manage_rates',
        'view_quotes',
        'create_quotes',
        'edit_drafts',
        'finalize_quotes',
        'cancel_quotes',
        'delete_quotes',
        'print_customer_quote',
        'view_workshop_analysis',
        'view_audit',
        'manage_settings',
    ];

    public const DEFAULT_ADMIN_EXCLUDED = ['manage_users'];

    /** مجوزهای ثابت کارمند — دقیقاً هفت مورد */
    public const STAFF = [
        'view_customers',
        'manage_customers',
        'view_rates',
        'view_quotes',
        'create_quotes',
        'edit_drafts',
        'print_customer_quote',
    ];

    public static function isKey(string $value): bool
    {
        return in_array($value, self::ALL, true);
    }

    /** حذف مقادیر ناشناخته و مرتب‌سازی بر اساس ترتیب رسمی فهرست */
    public static function normalize(?array $values): array
    {
        if ($values === null) {
            return [];
        }
        $set = [];
        foreach ($values as $v) {
            if (is_string($v) && self::isKey($v)) {
                $set[$v] = true;
            }
        }
        $out = [];
        foreach (self::ALL as $key) {
            if (isset($set[$key])) {
                $out[] = $key;
            }
        }
        return $out;
    }

    /**
     * مجوزهای مؤثر — معادل effectivePermissions:
     * حساب اصلی: همه؛ کارمند: STAFF؛ مدیر: همان ذخیره‌شده با فهرست مجاز هم‌خوان.
     * @param array{role:string,isPrimary?:bool,permissions?:?array} $user
     */
    public static function effective(array $user): array
    {
        if (!empty($user['isPrimary'])) {
            return self::ALL;
        }
        if (($user['role'] ?? '') !== 'admin') {
            return self::STAFF;
        }
        return self::normalize($user['permissions'] ?? null);
    }

    /** @param array{role:string,isPrimary?:bool,permissions?:?array} $user */
    public static function has(array $user, string $permission): bool
    {
        return in_array($permission, self::effective($user), true);
    }

    /** JSON مجوزها برای ذخیره — معادل serializePermissions منبع */
    public static function serialize(?array $values): string
    {
        return (string) json_encode(self::normalize($values), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    /** @return list<string> مجوزهای پیش‌فرض مدیر تازه (۱۳ مورد) */
    public static function defaultAdmin(): array
    {
        return array_values(array_filter(
            self::ALL,
            static fn (string $k): bool => !in_array($k, self::DEFAULT_ADMIN_EXCLUDED, true),
        ));
    }
}
