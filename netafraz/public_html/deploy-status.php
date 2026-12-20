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
    <dt>زمان آخرین نتیجه</dt><dd><?= $escape($time) ?></dd>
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
