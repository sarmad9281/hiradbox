<?php
/**
 * تبدیل تاریخ شمسی — پورت وفادار jalaali-js@2.0.1 (الگوریتم Borkowski)
 * + toJalaliParts از src/shared/jalali.ts (تنها تابع jalali که Worker استفاده می‌کند).
 * دامنه: jy ∈ [-61, 3177]؛ خارج از دامنه مثل منبع RangeError می‌دهد.
 */
declare(strict_types=1);

namespace HiradBox\Support;

final class Jalaali
{
    public const DISPLAY_TIMEZONE_OFFSET_MINUTES = 210; // UTC+03:30

    private const BREAKS = [
        -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181,
        1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
    ];

    public const MIN_JALAALI_YEAR = -61;
    public const MAX_JALAALI_YEAR = 3177;

    /** Integer division — معادل ~~(a / b) در منبع (truncate به سمت صفر) */
    private static function div(int $a, int $b): int
    {
        return (int) ($a / $b);
    }

    /** Mathematical modulo — a - ~~(a/b)*b (برای b>3 مثبت) */
    private static function mod(int $a, int $b): int
    {
        return $a - (int) ($a / $b) * $b;
    }

    /** @return array{gy:int,march:int,jump:int,n:int} */
    private static function jalCalCore(int $jy): array
    {
        if ($jy < self::MIN_JALAALI_YEAR || $jy > self::MAX_JALAALI_YEAR) {
            throw new \RangeError("Invalid Jalaali year $jy");
        }
        $gy = $jy + 621;
        $leapJ = -14;
        $jp = self::BREAKS[0];
        $jm = 0;
        $jump = 0;
        $len = count(self::BREAKS);
        for ($i = 1; $i < $len; $i++) {
            $jm = self::BREAKS[$i];
            $jump = $jm - $jp;
            if ($jy < $jm) {
                break;
            }
            $leapJ = $leapJ + self::div($jump, 33) * 8 + self::div(self::mod($jump, 33), 4);
            $jp = $jm;
        }
        $n = $jy - $jp;
        $leapJ = $leapJ + self::div($n, 33) * 8 + self::div(self::mod($n, 33) + 3, 4);
        if (self::mod($jump, 33) === 4 && $jump - $n === 4) {
            $leapJ += 1;
        }
        $leapG = self::div($gy, 4) - self::div((self::div($gy, 100) + 1) * 3, 4) - 150;
        $march = 20 + $leapJ - $leapG;
        return ['gy' => $gy, 'march' => $march, 'jump' => $jump, 'n' => $n];
    }

    private static function leapFromCycle(int $jump, int $n): int
    {
        $adjusted = $n;
        if ($jump - $n < 6) {
            $adjusted = $n - $jump + self::div($jump + 4, 33) * 33;
        }
        $leap = self::mod(self::mod($adjusted + 1, 33) - 1, 4);
        if ($leap === -1) {
            $leap = 4;
        }
        return $leap;
    }

    /** @return array{leap:int,gy:int,march:int} */
    public static function jalCal(int $jy): array
    {
        $c = self::jalCalCore($jy);
        return [
            'leap' => self::leapFromCycle($c['jump'], $c['n']),
            'gy' => $c['gy'],
            'march' => $c['march'],
        ];
    }

    /** @return array{gy:int,march:int} */
    public static function jalCalShort(int $jy): array
    {
        $c = self::jalCalCore($jy);
        return ['gy' => $c['gy'], 'march' => $c['march']];
    }

    public static function g2d(int $gy, int $gm, int $gd): int
    {
        $d = self::div(($gy + self::div($gm - 8, 6) + 100100) * 1461, 4)
            + self::div(153 * self::mod($gm + 9, 12) + 2, 5)
            + $gd - 34840408;
        $d = $d - self::div(self::div($gy + 100100 + self::div($gm - 8, 6), 100) * 3, 4) + 752;
        return $d;
    }

    /** @return array{gy:int,gm:int,gd:int} */
    public static function d2g(int $jdn): array
    {
        $j = 4 * $jdn + 139361631;
        $j = $j + self::div(self::div(4 * $jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
        $i = self::div(self::mod($j, 1461), 4) * 5 + 308;
        $gd = self::div(self::mod($i, 153), 5) + 1;
        $gm = self::mod(self::div($i, 153), 12) + 1;
        $gy = self::div($j, 1461) - 100100 + self::div(8 - $gm, 6);
        return ['gy' => $gy, 'gm' => $gm, 'gd' => $gd];
    }

    public static function j2d(int $jy, int $jm, int $jd): int
    {
        $r = self::jalCalShort($jy);
        return self::g2d($r['gy'], 3, $r['march']) + ($jm - 1) * 31
            - self::div($jm, 7) * ($jm - 7) + $jd - 1;
    }

    /** @return array{jy:int,jm:int,jd:int} */
    public static function d2j(int $jdn): array
    {
        $gy = self::d2g($jdn)['gy'];
        $jy = min($gy - 621, self::MAX_JALAALI_YEAR);
        $r = self::jalCal($jy);
        $jdn1f = self::g2d($r['gy'], 3, $r['march']);
        $k = $jdn - $jdn1f;
        if ($k >= 0) {
            if ($k <= 185) {
                return ['jy' => $jy, 'jm' => 1 + self::div($k, 31), 'jd' => self::mod($k, 31) + 1];
            }
            $k -= 186;
        } else {
            $jy -= 1;
            $k += 179;
            if ($r['leap'] === 1) {
                $k += 1;
            }
        }
        return ['jy' => $jy, 'jm' => 7 + self::div($k, 30), 'jd' => self::mod($k, 30) + 1];
    }

    /** @return array{jy:int,jm:int,jd:int} */
    public static function toJalaali(int $gy, int $gm, int $gd): array
    {
        return self::d2j(self::g2d($gy, $gm, $gd));
    }

    /** @return array{gy:int,gm:int,gd:int} */
    public static function toGregorian(int $jy, int $jm, int $jd): array
    {
        return self::d2g(self::j2d($jy, $jm, $jd));
    }

    public static function isLeapJalaaliYear(int $jy): bool
    {
        $jp = self::BREAKS[0];
        $jump = 0;
        $len = count(self::BREAKS);
        for ($i = 1; $i < $len; $i++) {
            $jm = self::BREAKS[$i];
            $jump = $jm - $jp;
            if ($jy < $jm) {
                break;
            }
            $jp = $jm;
        }
        return self::leapFromCycle($jump, $jy - $jp) === 0;
    }

    public static function jalaaliMonthLength(int $jy, int $jm): int
    {
        if ($jm <= 6) {
            return 31;
        }
        if ($jm <= 11) {
            return 30;
        }
        return self::isLeapJalaaliYear($jy) ? 30 : 29;
    }

    /**
     * تبدیل تاریخ UTC ذخیره‌شده به اجزای شمسی در منطقه زمانی نمایش —
     * معادل toJalaliParts از src/shared/jalali.ts
     * @return array{year:int,month:int,day:int,hour:int,minute:int}
     */
    public static function toJalaliParts(string $iso): array
    {
        $ts = self::parseIsoMs($iso);
        $shifted = $ts + self::DISPLAY_TIMEZONE_OFFSET_MINUTES * 60 * 1000;
        // اجزای UTC روی زمان جابه‌جاشده (مثل getUTC* در منبع)
        $sec = (int) floor($shifted / 1000);
        $date = new \DateTimeImmutable('@' . $sec, new \DateTimeZone('UTC'));
        $g = self::toJalaali((int) $date->format('Y'), (int) $date->format('n'), (int) $date->format('j'));
        return [
            'year' => $g['jy'],
            'month' => $g['jm'],
            'day' => $g['jd'],
            'hour' => (int) $date->format('G'),
            'minute' => (int) $date->format('i'),
        ];
    }

    /** new Date(iso).getTime()؛ نامعتبر → همان لحظهٔ حال (مثل منبع) */
    private static function parseIsoMs(string $iso): float
    {
        $iso = trim($iso);
        // فرمت‌های ذخیره‌شده در DB و خروجی toISOString: با میلی‌ثانیه و Z
        if (preg_match('/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\.(\d{3})Z$/', $iso, $m) === 1) {
            $sec = strtotime($m[1] . ' ' . $m[2] . ' UTC');
            if ($sec !== false) {
                return (float) $sec * 1000 + (int) $m[3];
            }
        }
        // بدون میلی‌ثانیه
        if (preg_match('/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})Z$/', $iso, $m) === 1) {
            $sec = strtotime($m[1] . ' ' . $m[2] . ' UTC');
            if ($sec !== false) {
                return (float) $sec * 1000;
            }
        }
        // سایر فرمت‌های پشتیبانی‌شده توسط Date
        $sec = strtotime($iso);
        if ($sec !== false && preg_match('/[zZ]|[+-]\d{2}:?\d{2}$/', $iso) === 1) {
            return (float) $sec * 1000;
        }
        if ($sec !== false && preg_match('/^\d{4}-\d{2}-\d{2}$/', $iso) === 1) {
            return (float) $sec * 1000;
        }
        // نامعتبر → اکنون (مثل new Date() در منبع)
        return (float) microtime(true) * 1000;
    }
}
