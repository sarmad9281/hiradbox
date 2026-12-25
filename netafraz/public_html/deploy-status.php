<?php
/** Public, minimal deployment status. Exposes no paths, credentials, or log messages. */
declare(strict_types=1);

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Content-Type-Options: nosniff');

$statusPath = dirname(__DIR__) . '/var/status.json';
$status = null;
if (is_file($statusPath)) {
    $decoded = json_decode((string) @file_get_contents($statusPath), true);
    if (is_array($decoded)) {
        $status = $decoded;
    }
}

$fields = [
    'result' => is_array($status) ? (string) ($status['result'] ?? 'unknown') : 'not_started',
    'sha' => is_array($status) ? (string) ($status['sha'] ?? '') : '',
    'tag' => is_array($status) ? (string) ($status['tag'] ?? '') : '',
    'time' => is_array($status) ? (string) ($status['time'] ?? '') : '',
    'cronRemovalRequired' => is_array($status) && !empty($status['cronRemovalRequired']),
];
$escape = static fn (string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

/* --- تبدیل میلادی به شمسی (همان الگوریتم Support/Jalaali.php، به‌صورت موضعی) --- */
function dsDiv(int $a, int $b): int
{
    return (int) ($a / $b);
}
function dsMod(int $a, int $b): int
{
    return $a - (int) ($a / $b) * $b;
}
/** @return array{leap:int,gy:int,march:int} */
function dsJalCal(int $jy): array
{
    $breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
    $gy = $jy + 621;
    $leapJ = -14;
    $jp = $breaks[0];
    $jm = 0;
    $jump = 0;
    $len = count($breaks);
    for ($i = 1; $i < $len; $i++) {
        $jm = $breaks[$i];
        $jump = $jm - $jp;
        if ($jy < $jm) {
            break;
        }
        $leapJ = $leapJ + dsDiv($jump, 33) * 8 + dsDiv(dsMod($jump, 33), 4);
        $jp = $jm;
    }
    $n = $jy - $jp;
    $leapJ = $leapJ + dsDiv($n, 33) * 8 + dsDiv(dsMod($n, 33) + 3, 4);
    if (dsMod($jump, 33) === 4 && $jump - $n === 4) {
        $leapJ += 1;
    }
    $leapG = dsDiv($gy, 4) - dsDiv((dsDiv($gy, 100) + 1) * 3, 4) - 150;
    $march = 20 + $leapJ - $leapG;
    $adjusted = $n;
    if ($jump - $n < 6) {
        $adjusted = $n - $jump + dsDiv($jump + 4, 33) * 33;
    }
    $leap = dsMod(dsMod($adjusted + 1, 33) - 1, 4);
    if ($leap === -1) {
        $leap = 4;
    }
    return ['leap' => $leap, 'gy' => $gy, 'march' => $march];
}
function dsG2d(int $gy, int $gm, int $gd): int
{
    $d = dsDiv(($gy + dsDiv($gm - 8, 6) + 100100) * 1461, 4)
        + dsDiv(153 * dsMod($gm + 9, 12) + 2, 5)
        + $gd - 34840408;
    return $d - dsDiv(dsDiv($gy + 100100 + dsDiv($gm - 8, 6), 100) * 3, 4) + 752;
}
/** @return array{jy:int,jm:int,jd:int} */
function dsToJalaali(int $gy, int $gm, int $gd): array
{
    $jdn = dsG2d($gy, $gm, $gd);
    // سال میلادی از روی روز ژولیانی (همان d2g در Support/Jalaali.php)
    $j = 4 * $jdn + 139361631;
    $j = $j + dsDiv(dsDiv(4 * $jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    $i = dsDiv(dsMod($j, 1461), 4) * 5 + 308;
    $gm2 = dsMod(dsDiv($i, 153), 12) + 1;
    $gy2 = dsDiv($j, 1461) - 100100 + dsDiv(8 - $gm2, 6);
    $jy = min($gy2 - 621, 3177);
    $r = dsJalCal($jy);
    $jdn1f = dsG2d($r['gy'], 3, $r['march']);
    $k = $jdn - $jdn1f;
    if ($k >= 0) {
        if ($k <= 185) {
            return ['jy' => $jy, 'jm' => 1 + dsDiv($k, 31), 'jd' => dsMod($k, 31) + 1];
        }
        $k -= 186;
    } else {
        $jy -= 1;
        $k += 179;
        if ($r['leap'] === 1) {
            $k += 1;
        }
    }
    return ['jy' => $jy, 'jm' => 7 + dsDiv($k, 30), 'jd' => dsMod($k, 30) + 1];
}
function dsFaDigits(string $value): string
{
    return strtr($value, ['0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴', '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹']);
}

$labels = [
    'ok' => 'انتشار موفق',
    'already_installed' => 'این نسخه قبلاً نصب شده',
    'not_started' => 'هنوز بررسی یا انتشار ثبت نشده',
    'usage' => 'تنظیم هدف انتشار نیاز به بررسی دارد',
    'release_lookup_failed' => 'دریافت اطلاعات نسخه انجام نشد',
    'download_failed' => 'دریافت بسته انجام نشد',
    'checksum_mismatch' => 'بررسی صحت بسته ناموفق بود',
    'manifest_mismatch' => 'بررسی فایل‌های بسته ناموفق بود',
    'swap_failed' => 'جایگزینی امن نسخه ناموفق بود؛ نسخه قبلی حفظ شد',
];
$result = $fields['result'];
$label = $labels[$result] ?? 'انتشار کامل نشد؛ نسخه قبلی حفظ شده است';
$version = $fields['tag'] !== '' ? $fields['tag'] : ($fields['sha'] !== '' ? $fields['sha'] : '—');
$time = $fields['time'] !== '' ? $fields['time'] : '—';
// زمان ذخیره‌شده UTC/ISO است؛ برای نمایش به وقت ایران (Asia/Tehran) و شمسی تبدیل می‌شود.
$displayTime = $time;
$timestamp = $fields['time'] !== '' ? strtotime($fields['time']) : false;
if ($timestamp !== false) {
    $dt = (new DateTimeImmutable('@' . $timestamp))->setTimezone(new DateTimeZone('Asia/Tehran'));
    $j = dsToJalaali((int) $dt->format('Y'), (int) $dt->format('n'), (int) $dt->format('j'));
    $displayTime = dsFaDigits(sprintf('%04d/%02d/%02d', $j['jy'], $j['jm'], $j['jd']))
        . ' — ' . dsFaDigits($dt->format('H:i:s'))
        . ' (به وقت ایران)';
}
$ok = in_array($result, ['ok', 'already_installed'], true);
?><!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>وضعیت انتشار هیرادباکس</title>
  <style>
    body{font-family:system-ui,Tahoma,sans-serif;background:#f4f6fa;color:#172033;margin:0;padding:24px}
    main{max-width:620px;margin:10vh auto;background:#fff;border:1px solid #dbe2ec;border-radius:14px;padding:24px;box-shadow:0 8px 28px #15233b12}
    h1{font-size:1.35rem;margin:0 0 18px}.state{padding:12px 14px;border-radius:9px;background:<?= $ok ? '#e9f8ef' : '#fff5df' ?>;color:<?= $ok ? '#17653a' : '#805600' ?>;font-weight:700}
    dl{display:grid;grid-template-columns:130px 1fr;gap:12px 16px;margin:22px 0 0}dt{color:#627087}dd{margin:0;overflow-wrap:anywhere;font-family:ui-monospace,monospace}
    .hint{line-height:1.8;color:#536078;margin:18px 0 0}button{font:inherit;border:0;border-radius:8px;padding:9px 14px;background:#1f5fbf;color:white;cursor:pointer;margin-top:18px}
  </style>
</head>
<body>
<main>
  <h1>وضعیت انتشار هیرادباکس</h1>
  <div class="state"><?= $escape($label) ?></div>
  <dl>
    <dt>نسخه</dt><dd><?= $escape($version) ?></dd>
    <dt>زمان آخرین نتیجه</dt><dd><?= $escape($displayTime) ?></dd>
    <dt>نیاز به حذف Cron موقت</dt><dd><?= $fields['cronRemovalRequired'] ? 'بله — پس از انتشار موفق، Cron را دستی حذف کن' : 'خیر' ?></dd>
  </dl>
  <?php if ($fields['cronRemovalRequired']): ?>
    <p class="hint">انتشار با موفقیت انجام شده است. اکنون job موقت را از DirectAdmin → Cron Jobs دستی حذف کن.</p>
  <?php elseif (!$ok): ?>
    <p class="hint">پس از اجرای Cron این صفحه را تازه‌سازی کن. جزئیات خطا در این صفحه نمایش داده نمی‌شود.</p>
  <?php endif; ?>
  <button type="button" onclick="location.reload()">تازه‌سازی وضعیت</button>
</main>
</body>
</html>
