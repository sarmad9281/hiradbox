<?php
/**
 * تنها فایل PHP در webroot — فرانت‌کنترل باریک.
 * Apache با .htaccess همهٔ /api/* را به همین فایل می‌فرستد؛
 * هیچ منطق، کانفیگ یا اتصال دیتابیسی در اینجا نیست.
 */
declare(strict_types=1);

require dirname(__DIR__) . '/app/src/bootstrap.php';

use HiradBox\Http\Request;

$request = Request::fromGlobals();
$response = HiradBox\handleRequest($request, $_SERVER, $_COOKIE);

http_response_code($response->status);
foreach ($response->extraHeaders as $name => $value) {
    header($name . ': ' . $value, true);
}
echo $response->body ?? '';
