<?php
/**
 * نشست و CSRF — معادل دقیق src/worker/lib/auth.ts
 * کوکی hb_session (HttpOnly, SameSite=Strict, ۱۲ ساعت)، توکن امضاشده با HMAC،
 * hash در DB و مقایسهٔ امن.
 */
declare(strict_types=1);

namespace HiradBox\Security;

use HiradBox\AppError;
use HiradBox\Db;
use HiradBox\Http\Response;
use HiradBox\Support\Util;

final class SessionAuth
{
    public const SESSION_COOKIE = 'hb_session';
    public const CSRF_HEADER = 'x-csrf-token';
    public const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // ۱۲ ساعت

    public function __construct(
        private readonly Db $db,
        private readonly string $secret,
    ) {
        if ($this->secret === '' || strlen($this->secret) < 16) {
            // در production نبود راز یک خطای پیکربندی است؛ به جای حدس‌زدن، خطا می‌دهیم.
            throw new \RuntimeException('SESSION_SECRET تنظیم نشده است.');
        }
    }

    private function sign(string $rawToken): string
    {
        return Util::hmacHex($this->secret, $rawToken);
    }

    /** Date.parse معادل روی ISO-8601 با میلی‌ثانیه (همهٔ رشته‌های منبع UTC با Z هستند) */
    private static function isoToMs(string $iso): float
    {
        if (preg_match('/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.(\d{3})Z$/', $iso, $m) === 1) {
            $sec = strtotime($m[1] . ' UTC');
            return ($sec === false ? 0.0 : (float) $sec) * 1000 + (int) $m[2];
        }
        $sec = strtotime($iso);
        return ($sec === false ? 0.0 : (float) $sec) * 1000;
    }

    /** @return array{token:string,csrfToken:string,expiresAt:string} */
    public function create(string $userId, ?string $userAgent): array
    {
        $rawToken = Util::randomHex(32);
        $tokenHash = $this->sign($rawToken);
        $csrfToken = Util::randomHex(24);
        $expiresAt = Util::isoFromMs((float) (microtime(true) * 1000) + self::SESSION_TTL_MS);
        $now = Util::nowIso();
        $this->db->run(
            'INSERT INTO sessions (id, user_id, token_hash, csrf_token, user_agent, created_at, expires_at, last_seen_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [Util::uuid(), $userId, $tokenHash, $csrfToken, $userAgent, $now, $expiresAt, $now],
        );
        return ['token' => $rawToken, 'csrfToken' => $csrfToken, 'expiresAt' => $expiresAt];
    }

    /** @return array{session:array<string,mixed>,user:array<string,mixed>,csrfToken:string}|null */
    public function resolve(?string $rawToken): ?array
    {
        if ($rawToken === null || $rawToken === '') {
            return null;
        }
        $tokenHash = $this->sign($rawToken);
        $row = $this->db->first(
            'SELECT s.id, s.user_id, s.token_hash, s.csrf_token, s.expires_at,
                    u.username, u.full_name, u.role, u.is_primary, u.permissions, u.active
               FROM sessions s
               JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ?',
            [$tokenHash],
        );
        if ($row === null) {
            return null;
        }
        if (!Util::timingSafeEqual((string) $row['token_hash'], $tokenHash)) {
            return null;
        }
        if ((int) $row['active'] !== 1) {
            return null;
        }
        // مقایسه مثل منبع: Date.parse(expires_at) <= Date.now() (با میلی‌ثانیه)
        $expiresMs = self::isoToMs((string) $row['expires_at']);
        if ($expiresMs <= microtime(true) * 1000) {
            $this->db->run('DELETE FROM sessions WHERE id = ?', [(string) $row['id']]);
            return null;
        }
        // به‌روزرسانی سبک آخرین بازدید (حداکثر یک بار در هر ۵ دقیقه)
        $this->db->run(
            'UPDATE sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?',
            [Util::nowIso(), (string) $row['id'], Util::isoFromMs(microtime(true) * 1000 - 5 * 60 * 1000)],
        );

        return [
            'session' => $row,
            'csrfToken' => (string) $row['csrf_token'],
            'user' => [
                'id' => (string) $row['user_id'],
                'username' => (string) $row['username'],
                'fullName' => (string) $row['full_name'],
                'role' => (string) $row['role'],
                'isPrimary' => (int) $row['is_primary'] === 1,
                // مقدار خام؛ index.php آن را با مجوزهای مؤثر جایگزین می‌کند
                'permissions' => [],
            ],
        ];
    }

    /** همه APIهای تغییردهنده باید هدر CSRF معتبر داشته باشند. */
    public function verifyCsrf(string $method, ?string $provided, string $csrfToken): void
    {
        if (in_array(strtoupper($method), ['GET', 'HEAD', 'OPTIONS'], true)) {
            return;
        }
        if ($provided === null || $provided === '' || !Util::timingSafeEqual($provided, $csrfToken)) {
            throw new AppError('FORBIDDEN', 'توکن امنیتی درخواست معتبر نیست. صفحه را دوباره بارگذاری کنید.', 403);
        }
    }

    /** @return array{httpOnly:bool,secure:bool,sameSite:string,path:string,maxAge:int} */
    public static function cookieOptions(bool $secure): array
    {
        return [
            'httpOnly' => true,
            'secure' => $secure,
            'sameSite' => 'Strict',
            'path' => '/',
            'maxAge' => (int) (self::SESSION_TTL_MS / 1000),
        ];
    }

    public static function requireAdmin(array $user): void
    {
        if (($user['role'] ?? '') !== 'admin') {
            throw new AppError('FORBIDDEN', 'این عملیات فقط برای مدیر مجاز است.', 403);
        }
    }

    /** افزودن کوکی نشست به پاسخ — معادل setSessionCookie */
    public static function attachCookie(Response $response, string $token, bool $secure): Response
    {
        return $response->withSetCookie(self::SESSION_COOKIE, $token, (int) (self::SESSION_TTL_MS / 1000), $secure);
    }

    /** پاک‌کردن کوکی نشست — معادل clearSessionCookie */
    public static function clearCookie(Response $response, bool $secure): Response
    {
        return $response->withSetCookie(self::SESSION_COOKIE, '', -1, $secure);
    }
}
