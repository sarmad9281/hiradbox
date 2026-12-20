<?php
/** پورت کامل routes/customers.ts — فهرست صفحه‌بندی‌شده با جستجو، جزئیات، ساخت، ویرایش */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\AppError;
use HiradBox\Db;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Security\Access;
use HiradBox\Support\Util;
use HiradBox\Support\Validation;

final class CustomerRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/customers', static fn (App $a, Request $r, array $p) => self::list($a, $r));
        $router->get('/api/customers/:id', static fn (App $a, Request $r, array $p) => self::get($a, $p));
        $router->post('/api/customers', static fn (App $a, Request $r, array $p) => self::create($a, $r));
        $router->put('/api/customers/:id', static fn (App $a, Request $r, array $p) => self::put($a, $r, $p));
    }

    private static function list(App $app, Request $request): Response
    {
        Access::requirePermission($app->authContext ?? [], 'view_customers');
        $q = Util::jsTrim((string) ($request->query['q'] ?? ''));
        $page = Util::clampInt($request->query['page'] ?? null, 1, 1000, 1);
        $pageSize = Util::clampInt($request->query['pageSize'] ?? null, 1, 100, 20);
        $offset = ($page - 1) * $pageSize;

        // LIKE با ESCAPE — کاراکترهای % و _ از کاربر ایمن می‌شوند
        $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $q) . '%';
        $where = $q !== '' ? "WHERE name LIKE ? ESCAPE '\\\\' OR phone LIKE ? ESCAPE '\\\\'" : '';
        $params = $q !== '' ? [$like, $like] : [];

        $totalRow = $app->db->first("SELECT COUNT(*) AS count FROM customers {$where}", $params);
        $rows = $app->db->all(
            "SELECT * FROM customers {$where} ORDER BY updated_at DESC LIMIT ? OFFSET ?",
            [...$params, $pageSize, $offset],
        );

        return Response::json([
            'ok' => true,
            'data' => [
                'items' => array_map([Db::class, 'mapCustomer'], $rows),
                'total' => (int) ($totalRow['count'] ?? 0),
                'page' => $page,
                'pageSize' => $pageSize,
            ],
        ]);
    }

    private static function get(App $app, array $params): Response
    {
        Access::requirePermission($app->authContext ?? [], 'view_customers');
        $row = $app->db->first('SELECT * FROM customers WHERE id = ?', [(string) $params['id']]);
        if (!$row) {
            throw AppError::notFound('مشتری یافت نشد.');
        }
        return Response::json(['ok' => true, 'data' => Db::mapCustomer($row)]);
    }

    /** @return array{name:?string,phone:?string,address:?string,note:?string} */
    private static function fields(array $body, bool $required): array
    {
        $v = new Validation($body);
        $name = $v->string('name', 'نام شخص یا شرکت', ['required' => $required, 'min' => 2, 'max' => 200]);
        $phone = $v->string('phone', 'شماره تماس', ['max' => 40]);
        $address = $v->string('address', 'آدرس', ['max' => 500]);
        $note = $v->string('note', 'توضیحات', ['max' => 1000]);
        $v->throwIfInvalid();
        return ['name' => $name, 'phone' => $phone, 'address' => $address, 'note' => $note];
    }

    private static function create(App $app, Request $request): Response
    {
        $auth = Access::requirePermission($app->authContext ?? [], 'manage_customers');
        $body = Util::parseBody($request->json());
        $fields = self::fields($body, true);
        $id = Util::uuid();
        $timestamp = Util::nowIso();
        $app->db->run(
            'INSERT INTO customers (id, name, phone, address, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            $id,
            $fields['name'],
            $fields['phone'],
            $fields['address'],
            $fields['note'],
            $timestamp,
            $timestamp,
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'customer.create',
            'entityType' => 'customer',
            'entityId' => $id,
            'details' => ['name' => $fields['name']],
        ]);

        $row = $app->db->first('SELECT * FROM customers WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapCustomer($row ?? [])], 201);
    }

    private static function put(App $app, Request $request, array $params): Response
    {
        $auth = Access::requirePermission($app->authContext ?? [], 'manage_customers');
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM customers WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('مشتری یافت نشد.');
        }

        $body = Util::parseBody($request->json());
        $fields = self::fields($body, true);

        $app->db->run(
            'UPDATE customers SET name = ?, phone = ?, address = ?, note = ?, updated_at = ? WHERE id = ?',
            $fields['name'],
            $fields['phone'],
            $fields['address'],
            $fields['note'],
            Util::nowIso(),
            $id,
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'customer.update',
            'entityType' => 'customer',
            'entityId' => $id,
            'details' => ['name' => $fields['name']],
        ]);

        $row = $app->db->first('SELECT * FROM customers WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapCustomer($row ?? [])]);
    }
}
