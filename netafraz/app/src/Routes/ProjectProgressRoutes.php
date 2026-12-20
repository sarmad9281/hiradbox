<?php
/**
 * پورت routes/project-progress.ts — گزارش پیشرفت پروژه (فقط حساب اصلی).
 * دادهٔ snapshot از Support/project-progress-data.php (پورت project-progress-data.ts).
 */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\AppError;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;

final class ProjectProgressRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/project-progress', static fn (App $a, Request $r, array $p) => self::index($a));
    }

    private static function index(App $app): Response
    {
        $user = $app->authContext['user'] ?? [];
        if (empty($user['isPrimary'])) {
            throw AppError::forbidden('نمایش پیشرفت پروژه فقط برای حساب اصلی در دسترس است.');
        }
        /** @var array<string,mixed> $snapshot */
        $snapshot = require __DIR__ . '/../Support/project-progress-data.php';
        return Response::json(['ok' => true, 'data' => $snapshot]);
    }
}
