<?php
/** پورت routes/audit.ts — گزارش رویدادها (فقط مدیر؛ صفحه‌بندی) */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\AppError;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Support\Util;

final class AuditRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/audit', static fn (App $a, Request $r, array $p) => self::list($a, $r));
    }

    private static function list(App $app, Request $request): Response
    {
        $auth = $app->authContext ?? [];
        if (($auth['user']['role'] ?? '') !== 'admin') {
            throw AppError::forbidden('مشاهده گزارش رویدادها فقط برای مدیر مجاز است.');
        }
        $page = Util::clampInt($request->query['page'] ?? null, 1, 10000, 1);
        $pageSize = Util::clampInt($request->query['pageSize'] ?? null, 1, 100, 50);
        $offset = ($page - 1) * $pageSize;

        $total = $app->db->first('SELECT COUNT(*) AS count FROM audit_logs');
        $rows = $app->db->all(
            'SELECT id, actor_name, action, entity_type, entity_id, details_json, created_at
               FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?',
            [$pageSize, $offset],
        );

        $items = [];
        foreach ($rows as $row) {
            $items[] = [
                'id' => $row['id'],
                'actorName' => $row['actor_name'],
                'action' => $row['action'],
                'entityType' => $row['entity_type'],
                'entityId' => $row['entity_id'],
                'details' => !empty($row['details_json']) ? json_decode((string) $row['details_json'], true) : null,
                'createdAt' => $row['created_at'],
            ];
        }

        return Response::json([
            'ok' => true,
            'data' => [
                'items' => $items,
                'total' => (int) ($total['count'] ?? 0),
                'page' => $page,
                'pageSize' => $pageSize,
            ],
        ]);
    }
}
