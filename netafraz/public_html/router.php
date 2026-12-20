<?php
/**
 * روتر برای `php -S` (تست محلی و parity — معادل رفتار .htaccess).
 *  - /api/* → api.php
 *  - فایل موجود (static) → خودش
 *  - بقیه → index.html (SPA fallback)
 * استفاده:
 *   php -S 127.0.0.1:8090 -t netafraz/public_html netafraz/public_html/router.php
 */
declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if (str_starts_with($path, '/api')) {
    require __DIR__ . '/api.php';
    return true;
}

$file = __DIR__ . $path;
if ($path !== '/' && is_file($file)) {
    return false; // سرو static توسط خود سرور
}

// SPA fallback — مثل RewriteRule ^ index.html [L]
readfile(__DIR__ . '/index.html');
return true;
