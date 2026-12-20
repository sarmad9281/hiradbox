<?php
/**
 * گذرواژه — معادل دقیق src/worker/lib/password.ts
 * PBKDF2-SHA256 با salt هگز و خروجی هگز؛ هرگز رمز plaintext ذخیره/لاگ نمی‌شود.
 */
declare(strict_types=1);

namespace HiradBox\Security;

use HiradBox\Support\Util;

final class Password
{
    private const KEY_LENGTH_BITS = 256;
    // محدودیت WebCrypto در Workers؛ تعداد نگهداری‌شده در DB هنگام verify رعایت می‌شود.
    public const DEFAULT_ITERATIONS = 100000;
    public const MIN_ITERATIONS = 100000;

    /** @return array{hash:string,salt:string,iterations:int} */
    public static function hash(string $password, ?int $iterations = null, ?string $salt = null): array
    {
        $iterations = max(self::MIN_ITERATIONS, $iterations ?? self::DEFAULT_ITERATIONS);
        $salt = $salt ?? Util::randomHex(16);
        $hash = hash_pbkdf2('sha256', $password, $salt, $iterations, self::KEY_LENGTH_BITS / 8, false);
        return ['hash' => $hash, 'salt' => $salt, 'iterations' => $iterations];
    }

    /** @param array{hash:string,salt:string,iterations:int} $stored */
    public static function verify(string $password, array $stored): bool
    {
        $derived = self::hash($password, (int) $stored['iterations'], (string) $stored['salt']);
        return Util::timingSafeEqual($derived['hash'], (string) $stored['hash']);
    }

    /** @return array{ok:bool,message?:string} */
    public static function validatePolicy(string $password): array
    {
        if (strlen($password) < 8) {
            return ['ok' => false, 'message' => 'رمز عبور باید حداقل ۸ کاراکتر باشد.'];
        }
        if (strlen($password) > 200) {
            return ['ok' => false, 'message' => 'رمز عبور بیش از حد بلند است.'];
        }
        // حرف (لاتین یا فارسی U+0600..U+06FF) + عدد — عین regex منبع
        $hasLetter = preg_match('/[A-Za-z\x{0600}-\x{06FF}]/u', $password) === 1;
        $hasDigit = preg_match('/[0-9]/', $password) === 1;
        if (!$hasLetter || !$hasDigit) {
            return ['ok' => false, 'message' => 'رمز عبور باید شامل حرف و عدد باشد.'];
        }
        return ['ok' => true];
    }
}
