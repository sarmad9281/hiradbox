<?php
/** پورت routes/health.ts — liveness و readiness */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\Db;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Support\Util;

final class HealthRoutes
{
    private const REQUIRED_TABLES = 3;
    private const MIN_SESSION_SECRET_LENGTH = 16;

    public static function register(Router $router): void
    {
        $readiness = static function (App $app, Request $request, array $params): Response {
            return self::readiness($app);
        };

        // ریشهٔ API (همان api.get('/') در Worker)
        $apiInfo = static fn (App $app, Request $r, array $p) =>
            Response::json(['ok' => true, 'data' => ['name' => 'HiradBox API', 'version' => '1.0.0']]);
        $router->get('/api', $apiInfo);
        $router->get('/api/', $apiInfo);

        // Liveness: فقط زنده بودن فرایند
        $router->get('/api/health/live', static fn (App $app, Request $r, array $p) =>
            Response::json(['ok' => true, 'data' => ['status' => 'alive']]));

        $router->get('/api/health', $readiness);
        $router->get('/api/health/', $readiness);
        $router->get('/api/health/ready', $readiness);
    }

    private static function readiness(App $app): Response
    {
        $databaseOk = false;
        try {
            if ($app->db !== null) {
                $row = $app->db->first(
                    "SELECT COUNT(*) AS table_count FROM information_schema.tables
                      WHERE table_schema = DATABASE()
                        AND table_name IN ('users','app_settings','quotes')",
                );
                $databaseOk = (int) ($row['table_count'] ?? 0) === self::REQUIRED_TABLES;
            }
        } catch (\Throwable) {
            $databaseOk = false;
        }

        $secret = (string) ($app->config['sessionSecret'] ?? '');
        $authenticationOk = strlen($secret) >= self::MIN_SESSION_SECRET_LENGTH;
        $ready = $databaseOk && $authenticationOk;

        return Response::json([
            'ok' => true,
            'data' => [
                'status' => $ready ? 'ok' : 'degraded',
                'database' => $databaseOk ? 'ok' : 'error',
                'authentication' => $authenticationOk ? 'configured' : 'misconfigured',
                'time' => Util::nowIso(),
                'version' => '1.0.0',
            ],
        ], $ready ? 200 : 503);
    }
}
