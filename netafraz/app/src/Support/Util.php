<?php
/**
 * متدهای کمکی سطح بالا — پورت src/worker/lib/util.ts (و بخش‌هایی از validation)
 */
declare(strict_types=1);

namespace HiradBox\Support;

use HiradBox\AppError;

final class Util
{
    private static ?string $uuidV4 = null;

    public static function nowIso(): string
    {
        $micro = microtime(true);
        $seconds = (int) floor($micro);
        $ms = (int) round(($micro - $seconds) * 1000);
        if ($ms >= 1000) { // نادر: مرز ثانیه
            $seconds++;
            $ms -= 1000;
        }
        return gmdate('Y-m-d\\TH:i:s', $seconds) . sprintf('.%03d', $ms) . 'Z';
    }

    /** UUID v4 با خط تیره — معادل crypto.randomUUID() */
    public static function uuid(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        $hex = bin2hex($bytes);
        return sprintf(
            '%s-%s-%s-%s-%s',
            substr($hex, 0, 8),
            substr($hex, 8, 4),
            substr($hex, 12, 4),
            substr($hex, 16, 4),
            substr($hex, 20, 12),
        );
    }

    /**
     * طول رشته به معنای JS: تعداد واحد UTF-16 (ایموجی‌های بزرگ ۲ واحد).
     */
    public static function jsLength(string $s): int
    {
        if ($s === '') {
            return 0;
        }
        $count = preg_match_all('/./us', $s);
        if ($count === false || $count === 0) {
            // نامعتبر یا خالی بعد از مصرف — مثل (s as string).length بایتی نیست؛
            // برای ایمنی خالی نمی‌شود: نامعتبر → طول بایتی (مصرف‌کننده ورودی معتبر UTF-8 دارد)
            return strlen($s);
        }
        // هر کدپوینت بزرگ‌تر از BMP دو واحد UTF-16 می‌گیرد
        $units = 0;
        if (preg_match_all('/./u', $s, $m) > 0) {
            foreach ($m[0] as $ch) {
                $cp = self::utf8Ord($ch);
                $units += $cp > 0xFFFF ? 2 : 1;
            }
            return $units;
        }
        return $count;
    }

    private static function utf8Ord(string $ch): int
    {
        $b = ord($ch[0]);
        if ($b < 0x80) {
            return $b;
        }
        if ($b < 0xE0) {
            return (($b & 0x1F) << 6) | (ord($ch[1]) & 0x3F);
        }
        if ($b < 0xF0) {
            return (($b & 0x0F) << 12) | ((ord($ch[1]) & 0x3F) << 6) | (ord($ch[2]) & 0x3F);
        }
        return (($b & 0x07) << 18) | ((ord($ch[1]) & 0x3F) << 12) | ((ord($ch[2]) & 0x3F) << 6) | (ord($ch[3]) & 0x3F);
    }

    /** trim مطابق String.prototype.trim در JS */
    public static function jsTrim(string $s): string
    {
        return (string) preg_replace('/^[\s\x{FEFF}]+|[\s\x{FEFF}]+$/u', '', $s);
    }

    /**
     * معادل Number(str) در JS برای رشته‌های عددی فرم (بعد از حذف جداکننده‌ها).
     * NAN برای نامعتبر — منفی بی‌نهایت/مثبت بی‌نهایت غیرممکن اینجا.
     */
    public static function jsNumber(string $s): float
    {
        // Number('') و Number(' ') صفر می‌شوند
        if ($s === '' || preg_match('/^\s*$/', $s) === 1) {
            return 0.0;
        }
        if (preg_match('/^0[xX]([0-9a-fA-F]+)$/', $s, $m) === 1) {
            return (float) hexdec($m[1]);
        }
        if (preg_match('/^0[bB]([01]+)$/', $s, $m) === 1) {
            return (float) bindec($m[1]);
        }
        if (preg_match('/^0[oO]([0-7]+)$/', $s, $m) === 1) {
            return (float) octdec($m[1]);
        }
        if (is_numeric($s)) {
            return (float) $s;
        }
        return NAN;
    }

    /**
     * معادل Date.parse(str).toISOString() — فقط برای قالب‌های واقعی ورودی‌های محصول:
     *  - تاریخ خالی YYYY-MM-DD → نیمه‌شب UTC (قانون ES2015+)
     *  - تاریخ‌زمان با Z یا offset → تبدیل به UTC
     *  - بدون offset → UTC (سرور Worker هم UTC بود)
     * خروجی: Y-m-dTH:i:s.vZ
     */
    public static function jsDateToIso(string $s): ?string
    {
        $s = trim($s);
        if ($s === '') {
            return null;
        }
        try {
            if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m) === 1) {
                if (!checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
                    return null;
                }
                return sprintf('%s-%s-%sT00:00:00.000Z', $m[1], $m[2], $m[3]);
            }
            // جزئیات: YYYY-MM-DDTHH:mm[:ss[.sss]][Z|±HH:MM] یا با فاصله
            $pattern = '/^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(Z|z|[+-]\d{2}:?\d{2})?$/';
            if (preg_match($pattern, $s, $m) !== 1) {
                return null;
            }
            $year = (int) $m[1];
            $month = (int) $m[2];
            $day = (int) $m[3];
            $hour = (int) $m[4];
            $minute = (int) $m[5];
            $second = (int) ($m[6] ?? 0);
            $ms = (int) str_pad($m[7] ?? '0', 3, '0');
            if (!checkdate($month, $day, $year) || $hour > 23 || $minute > 59 || $second > 60 || $ms > 999) {
                return null;
            }
            $offsetSeconds = 0;
            $tz = $m[8] ?? '';
            if ($tz !== '' && $tz !== 'Z' && $tz !== 'z') {
                $sign = $tz[0] === '-' ? -1 : 1;
                $tzClean = str_replace(':', '', substr($tz, 1));
                if (strlen($tzClean) !== 4) {
                    return null;
                }
                $offsetSeconds = $sign * ((int) substr($tzClean, 0, 2) * 3600 + (int) substr($tzClean, 2, 2) * 60);
            }
            $epoch = gmmktime($hour, $minute, $second, $month, $day, $year) - $offsetSeconds;
            return gmdate('Y-m-d\\TH:i:s', $epoch) . sprintf('.%03dZ', $ms);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * پارس بدنه — معادل parseBody منبع: فقط JSON از نوع object مجاز است (400 نه 422).
     * Request::json() قبلاً نوع object را تضمین کرده (آرایه/مقیاس → null → همین‌جا 400).
     * @return array<string,mixed>
     */
    public static function parseBody(mixed $decoded): array
    {
        if (is_array($decoded)) {
            /** @var array<string,mixed> $arr */
            $arr = $decoded;
            return $arr;
        }
        throw AppError::create('VALIDATION_ERROR', 'بدنه درخواست معتبر نیست.', 400);
    }

    /** round دو اعشار — معادل Number((Math.round(x*100)/100).toFixed(2)) در دامنهٔ فرمول */
    public static function round2(float $x): float
    {
        $y = $x * 100;
        $r = (floor($y) + (fmod($y, 1) >= 0.5 ? 1 : 0)) / 100;
        // toFixed(2) سپس parseFloat — برای اعداد دامنهٔ قیمت هم‌ارز است
        return (float) number_format($r, 2, '.', '');
    }

    /** @param list<array<string,mixed>> $items @param callable(array<string,mixed>,array<string,mixed>):int $cmp */
    public static function stableSort(array &$items, callable $cmp): void
    {
        $indexed = [];
        foreach ($items as $i => $item) {
            $indexed[] = [$i, $item];
        }
        usort($indexed, static function (array $a, array $b) use ($cmp): int {
            $r = $cmp($a[1], $b[1]);
            return $r !== 0 ? $r : ($a[0] < $b[0] ? -1 : 1);
        });
        $items = array_map(static fn (array $p) => $p[1], $indexed);
    }

    /** قالب عدد با جداکنندهٔ هزارگان اعشاری (برای لاگ/پیام) — فقط نمایش */
    public static function toPersianDigits(string $s): string
    {
        return strtr($s, '0123456789', '۰۱۲۳۴۵۶۷۸۹');
    }

    /** HMAC-SHA256 hex — معادل hmacHex منبع */
    public static function hmacHex(string $secret, string $data): string
    {
        return hash_hmac('sha256', $data, $secret);
    }

    /** رشتهٔ هگز تصادفی — معادل randomBytes(n).toString('hex') */
    public static function randomHex(int $bytes): string
    {
        return bin2hex(random_bytes($bytes));
    }

    /** مقایسهٔ امن رشته‌ها — معادل crypto.timingSafeEqual */
    public static function timingSafeEqual(string $a, string $b): bool
    {
        $len = strlen($a);
        if ($len !== strlen($b)) {
            return false;
        }
        $diff = 0;
        for ($i = 0; $i < $len; $i++) {
            $diff |= ord($a[$i]) ^ ord($b[$i]);
        }
        return $diff === 0;
    }

    /** clampInt منبع: محدودسازی عدد صحیح بازه */
    public static function clampInt(mixed $value, int $min, int $max, int $fallback): int
    {
        $num = is_int($value) || is_float($value) ? (float) $value : (is_string($value) ? (float) $value : NAN);
        if (!is_finite($num)) {
            return $fallback;
        }
        $trunc = $num >= 0 ? floor($num) : ceil($num);
        return min($max, max($min, (int) $trunc));
    }

    /** میلی‌ثانیه epoch → ISO با میلی‌ثانیه Z — معادل new Date(ms).toISOString() */
    public static function isoFromMs(float $ms): string
    {
        $seconds = (int) floor($ms / 1000);
        $milli = (int) round($ms - $seconds * 1000);
        if ($milli >= 1000) {
            $seconds++;
            $milli -= 1000;
        }
        if ($milli < 0) {
            $seconds--;
            $milli += 1000;
        }
        return gmdate('Y-m-d\\TH:i:s', $seconds) . sprintf('.%03dZ', $milli);
    }
}
