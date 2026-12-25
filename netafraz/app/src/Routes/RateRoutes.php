<?php
/**
 * پورت کامل routes/rates.ts — نرخ مقوا و روکش:
 * مشاهده، ساخت، ویرایش (با قاعدهٔ عدم تغییر سابقهٔ استفاده‌شده)، نسخهٔ جدید، حذف.
 */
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

final class RateRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/rates/board', static fn (App $a, Request $r, array $p) => self::listBoard($a, $r));
        $router->get('/api/rates/board/:id', static fn (App $a, Request $r, array $p) => self::getBoard($a, $p));
        $router->post('/api/rates/board', static fn (App $a, Request $r, array $p) => self::createBoard($a, $r));
        $router->put('/api/rates/board/:id', static fn (App $a, Request $r, array $p) => self::putBoard($a, $r, $p));
        $router->post('/api/rates/board/:id/version', static fn (App $a, Request $r, array $p) => self::versionBoard($a, $r, $p));
        $router->delete('/api/rates/board/:id', static fn (App $a, Request $r, array $p) => self::deleteBoard($a, $p));
        $router->get('/api/rates/cover', static fn (App $a, Request $r, array $p) => self::listCover($a, $r));
        // سایزهای شیت روکش قبل از cover/:id ثبت می‌شوند؛ روتر PHP اولین تطابق را برمی‌گرداند
        $router->get('/api/rates/cover-sizes', static fn (App $a, Request $r, array $p) => self::listCoverSizes($a, $r));
        $router->post('/api/rates/cover-sizes', static fn (App $a, Request $r, array $p) => self::createCoverSize($a, $r));
        $router->put('/api/rates/cover-sizes/:id', static fn (App $a, Request $r, array $p) => self::putCoverSize($a, $r, $p));
        $router->delete('/api/rates/cover-sizes/:id', static fn (App $a, Request $r, array $p) => self::deleteCoverSize($a, $p));
        $router->get('/api/rates/cover/:id', static fn (App $a, Request $r, array $p) => self::getCover($a, $p));
        $router->post('/api/rates/cover', static fn (App $a, Request $r, array $p) => self::createCover($a, $r));
        $router->put('/api/rates/cover/:id', static fn (App $a, Request $r, array $p) => self::putCover($a, $r, $p));
        $router->post('/api/rates/cover/:id/version', static fn (App $a, Request $r, array $p) => self::versionCover($a, $r, $p));
        $router->delete('/api/rates/cover/:id', static fn (App $a, Request $r, array $p) => self::deleteCover($a, $p));
    }

    private static function viewer(App $app): void
    {
        Access::requirePermission($app->authContext ?? [], 'view_rates');
    }

    private static function editor(App $app): array
    {
        return Access::requirePermission($app->authContext ?? [], 'manage_rates');
    }

    // ——— نرخ مقوا ———

    private static function listBoard(App $app, Request $request): Response
    {
        self::viewer($app);
        $includeInactive = ($request->query['includeInactive'] ?? '') === '1';
        $rows = $app->db->all(
            'SELECT * FROM board_rates ' . ($includeInactive ? '' : 'WHERE active = 1')
            . ' ORDER BY active DESC, effective_from DESC, created_at DESC',
        );
        return Response::json(['ok' => true, 'data' => array_map([Db::class, 'mapBoardRate'], $rows)]);
    }

    private static function getBoard(App $app, array $params): Response
    {
        self::viewer($app);
        $row = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [(string) $params['id']]);
        if (!$row) {
            throw AppError::notFound('نرخ مقوا یافت نشد.');
        }
        return Response::json(['ok' => true, 'data' => Db::mapBoardRate($row)]);
    }

    /** @return array<string,mixed> */
    private static function boardFields(array $body): array
    {
        $v = new Validation($body);
        $title = $v->string('title', 'عنوان نرخ', ['required' => true, 'min' => 2, 'max' => 150]);
        $thicknessMm = $v->number('thicknessMm', 'ضخامت', ['required' => true]);
        $sheetWidthMm = $v->number('sheetWidthMm', 'عرض ورق', ['required' => true, 'min' => 1, 'max' => 5000]);
        $sheetLengthMm = $v->number('sheetLengthMm', 'طول ورق', ['required' => true, 'min' => 1, 'max' => 5000]);
        $pricePerKgToman = $v->number('pricePerKgToman', 'قیمت هر کیلو', ['required' => true, 'min' => 0, 'max' => 1000000000, 'integer' => true]);
        $sheetWeightKg = $v->number('sheetWeightKg', 'وزن هر ورق', ['required' => true, 'min' => 0.0001, 'max' => 500]);
        $moldCostToman = $v->number('moldCostToman', 'هزینه ساخت قالب', ['min' => 0, 'max' => 1000000000, 'integer' => true]);
        $effectiveFrom = $v->isoDate('effectiveFrom', 'تاریخ مؤثر', ['required' => true]);
        $active = $v->boolean('active');
        $note = $v->string('note', 'توضیحات', ['max' => 500]);
        $v->throwIfInvalid();

        if ($thicknessMm !== 1.5 && $thicknessMm !== 2.0) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['thicknessMm' => 'ضخامت مقوا باید ۱.۵ یا ۲ میلی‌متر باشد.']);
        }

        return [
            'title' => $title,
            'thicknessMm' => $thicknessMm,
            'sheetWidthMm' => (float) round((float) $sheetWidthMm),
            'sheetLengthMm' => (float) round((float) $sheetLengthMm),
            'pricePerKgToman' => (float) round((float) $pricePerKgToman),
            'sheetWeightKg' => $sheetWeightKg,
            'moldCostToman' => (float) round((float) ($moldCostToman ?? 0)),
            'effectiveFrom' => $effectiveFrom,
            'active' => $active ?? true,
            'note' => $note,
        ];
    }

    private static function createBoard(App $app, Request $request): Response
    {
        $auth = self::editor($app);
        $body = Util::parseBody($request->json());
        $fields = self::boardFields($body);
        $id = Util::uuid();
        $timestamp = Util::nowIso();

        $app->db->run(
            'INSERT INTO board_rates (id, title, thickness_mm, sheet_width_mm, sheet_length_mm, price_per_kg_toman,
                                     sheet_weight_kg, mold_cost_toman, effective_from, active, note, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            $id,
            $fields['title'],
            $fields['thicknessMm'],
            $fields['sheetWidthMm'],
            $fields['sheetLengthMm'],
            $fields['pricePerKgToman'],
            $fields['sheetWeightKg'],
            $fields['moldCostToman'],
            $fields['effectiveFrom'],
            $fields['active'] ? 1 : 0,
            $fields['note'],
            $timestamp,
            $timestamp,
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'board_rate.create',
            'entityType' => 'board_rate',
            'entityId' => $id,
            'details' => $fields,
        ]);

        $row = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapBoardRate($row ?? [])], 201);
    }

    private static function putBoard(App $app, Request $request, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('نرخ مقوا یافت نشد.');
        }

        $body = Util::parseBody($request->json());
        $fields = self::boardFields($body);

        $used = $app->db->first('SELECT COUNT(*) AS count FROM quotes WHERE board_rate_id = ?', [$id]);
        $immutableFieldsChanged =
            $existing['title'] !== $fields['title']
            || (float) $existing['thickness_mm'] !== (float) $fields['thicknessMm']
            || (float) $existing['sheet_width_mm'] !== (float) $fields['sheetWidthMm']
            || (float) $existing['sheet_length_mm'] !== (float) $fields['sheetLengthMm']
            || (int) $existing['price_per_kg_toman'] !== (int) $fields['pricePerKgToman']
            || (float) $existing['sheet_weight_kg'] !== (float) $fields['sheetWeightKg']
            || (int) ($existing['mold_cost_toman'] ?? 0) !== (int) $fields['moldCostToman']
            || $existing['effective_from'] !== $fields['effectiveFrom']
            || (($existing['note'] ?? '') !== ($fields['note'] ?? ''));
        if ((int) ($used['count'] ?? 0) > 0 && $immutableFieldsChanged) {
            throw AppError::conflict('این نرخ در استعلام استفاده شده و سابقه آن قابل تغییر نیست. نسخه جدید نرخ بسازید.');
        }

        $app->db->run(
            'UPDATE board_rates SET title = ?, thickness_mm = ?, sheet_width_mm = ?, sheet_length_mm = ?, price_per_kg_toman = ?,
               sheet_weight_kg = ?, mold_cost_toman = ?, effective_from = ?, active = ?, note = ?, updated_at = ? WHERE id = ?',
            $fields['title'],
            $fields['thicknessMm'],
            $fields['sheetWidthMm'],
            $fields['sheetLengthMm'],
            $fields['pricePerKgToman'],
            $fields['sheetWeightKg'],
            $fields['moldCostToman'],
            $fields['effectiveFrom'],
            $fields['active'] ? 1 : 0,
            $fields['note'],
            Util::nowIso(),
            $id,
        );

        $changes = [];
        if ((int) $existing['price_per_kg_toman'] !== (int) $fields['pricePerKgToman']) {
            $changes['pricePerKgToman'] = ['from' => $existing['price_per_kg_toman'], 'to' => $fields['pricePerKgToman']];
        }
        if ((float) $existing['sheet_weight_kg'] !== (float) $fields['sheetWeightKg']) {
            $changes['sheetWeightKg'] = ['from' => $existing['sheet_weight_kg'], 'to' => $fields['sheetWeightKg']];
        }
        if ((int) ($existing['mold_cost_toman'] ?? 0) !== (int) $fields['moldCostToman']) {
            $changes['moldCostToman'] = ['from' => $existing['mold_cost_toman'] ?? 0, 'to' => $fields['moldCostToman']];
        }
        if (((int) $existing['active'] === 1) !== $fields['active']) {
            $changes['active'] = $fields['active'];
        }
        if ($existing['effective_from'] !== $fields['effectiveFrom']) {
            $changes['effectiveFrom'] = ['from' => $existing['effective_from'], 'to' => $fields['effectiveFrom']];
        }

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'board_rate.update',
            'entityType' => 'board_rate',
            'entityId' => $id,
            'details' => $changes,
        ]);

        $row = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapBoardRate($row ?? [])]);
    }

    private static function versionBoard(App $app, Request $request, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('نرخ مقوا یافت نشد.');
        }

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $pricePerKgToman = $v->number('pricePerKgToman', 'قیمت هر کیلو', ['required' => true, 'min' => 0, 'max' => 1000000000, 'integer' => true]);
        $sheetWeightKg = $v->number('sheetWeightKg', 'وزن هر ورق', ['min' => 0.0001, 'max' => 500]);
        $moldCostToman = $v->number('moldCostToman', 'هزینه ساخت قالب', ['min' => 0, 'max' => 1000000000, 'integer' => true]);
        $effectiveFrom = $v->isoDate('effectiveFrom', 'تاریخ مؤثر', ['required' => true]);
        $v->throwIfInvalid();

        $newId = Util::uuid();
        $timestamp = Util::nowIso();
        $app->db->tx(static function (Db $tx) use ($timestamp, $existing, $newId, $pricePerKgToman, $sheetWeightKg, $moldCostToman, $effectiveFrom): void {
            $tx->run('UPDATE board_rates SET active = 0, updated_at = ? WHERE id = ? AND active = 1', [$timestamp, $existing['id']]);
            $tx->run(
                'INSERT INTO board_rates (id, title, thickness_mm, sheet_width_mm, sheet_length_mm, price_per_kg_toman,
                                         sheet_weight_kg, mold_cost_toman, effective_from, active, note, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)',
                $newId,
                $existing['title'],
                $existing['thickness_mm'],
                $existing['sheet_width_mm'],
                $existing['sheet_length_mm'],
                (float) round((float) $pricePerKgToman),
                $sheetWeightKg ?? $existing['sheet_weight_kg'],
                (float) round((float) ($moldCostToman ?? $existing['mold_cost_toman'] ?? 0)),
                $effectiveFrom,
                $existing['note'],
                $timestamp,
                $timestamp,
            );
        });

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'board_rate.new_version',
            'entityType' => 'board_rate',
            'entityId' => $newId,
            'details' => [
                'previousId' => $existing['id'],
                'pricePerKgToman' => ['from' => $existing['price_per_kg_toman'], 'to' => (float) round((float) $pricePerKgToman)],
                'moldCostToman' => ['from' => $existing['mold_cost_toman'] ?? 0, 'to' => (float) round((float) ($moldCostToman ?? $existing['mold_cost_toman'] ?? 0))],
                'effectiveFrom' => $effectiveFrom,
            ],
        ]);

        $row = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$newId]);
        return Response::json(['ok' => true, 'data' => Db::mapBoardRate($row ?? [])], 201);
    }

    private static function deleteBoard(App $app, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('نرخ مقوا یافت نشد.');
        }
        $used = $app->db->first('SELECT COUNT(*) AS count FROM quotes WHERE board_rate_id = ?', [$id]);
        if ((int) ($used['count'] ?? 0) > 0) {
            throw AppError::conflict('این نرخ در استعلام‌ها استفاده شده و قابل حذف نیست. آن را غیرفعال کنید.');
        }
        $app->db->run('DELETE FROM board_rates WHERE id = ?', [$id]);
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'board_rate.delete',
            'entityType' => 'board_rate',
            'entityId' => $id,
            'details' => ['title' => $existing['title']],
        ]);
        return Response::json(['ok' => true, 'data' => ['deleted' => true]]);
    }

    // ——— نرخ روکش ———

    private static function listCover(App $app, Request $request): Response
    {
        self::viewer($app);
        $includeInactive = ($request->query['includeInactive'] ?? '') === '1';
        $rows = $app->db->all(
            'SELECT * FROM cover_rates ' . ($includeInactive ? '' : 'WHERE active = 1')
            . ' ORDER BY active DESC, effective_from DESC, created_at DESC',
        );
        return Response::json(['ok' => true, 'data' => array_map([Db::class, 'mapCoverRate'], $rows)]);
    }

    private static function getCover(App $app, array $params): Response
    {
        self::viewer($app);
        $row = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [(string) $params['id']]);
        if (!$row) {
            throw AppError::notFound('نرخ روکش یافت نشد.');
        }
        return Response::json(['ok' => true, 'data' => Db::mapCoverRate($row)]);
    }

    /** @return array<string,mixed> */
    private static function coverFields(array $body): array
    {
        $v = new Validation($body);
        $title = $v->string('title', 'عنوان روکش', ['required' => true, 'min' => 2, 'max' => 150]);
        $kind = $v->enumValue('kind', 'نوع روکش', ['glossy', 'fantasy', 'printed', 'custom'], ['required' => true]);
        $sheetWidthMm = $v->number('sheetWidthMm', 'عرض شیت', ['required' => true, 'min' => 1, 'max' => 5000]);
        $sheetLengthMm = $v->number('sheetLengthMm', 'طول شیت', ['required' => true, 'min' => 1, 'max' => 5000]);
        $pricePerSheetToman = $v->number('pricePerSheetToman', 'قیمت هر شیت', [
            'required' => $kind !== 'glossy',
            'min' => $kind === 'glossy' ? 0 : 1,
            'max' => 1000000000,
            'integer' => true,
        ]);
        $effectiveFrom = $v->isoDate('effectiveFrom', 'تاریخ مؤثر', ['required' => true]);
        $active = $v->boolean('active');
        $note = $v->string('note', 'توضیحات', ['max' => 500]);
        $v->throwIfInvalid();

        return [
            'title' => $title,
            'kind' => $kind,
            'sheetWidthMm' => (float) round((float) $sheetWidthMm),
            'sheetLengthMm' => (float) round((float) $sheetLengthMm),
            'pricePerSheetToman' => (float) round((float) ($pricePerSheetToman ?? 0)),
            'effectiveFrom' => $effectiveFrom,
            'active' => $active ?? true,
            'note' => $note,
        ];
    }

    private static function createCover(App $app, Request $request): Response
    {
        $auth = self::editor($app);
        $body = Util::parseBody($request->json());
        $fields = self::coverFields($body);
        $id = Util::uuid();
        $timestamp = Util::nowIso();
        $app->db->run(
            'INSERT INTO cover_rates (id, title, kind, sheet_width_mm, sheet_length_mm, price_per_sheet_toman,
                                      effective_from, active, note, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            $id,
            $fields['title'],
            $fields['kind'],
            $fields['sheetWidthMm'],
            $fields['sheetLengthMm'],
            $fields['pricePerSheetToman'],
            $fields['effectiveFrom'],
            $fields['active'] ? 1 : 0,
            $fields['note'],
            $timestamp,
            $timestamp,
        );
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_rate.create',
            'entityType' => 'cover_rate',
            'entityId' => $id,
            'details' => $fields,
        ]);
        $row = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapCoverRate($row ?? [])], 201);
    }

    private static function putCover(App $app, Request $request, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('نرخ روکش یافت نشد.');
        }

        $body = Util::parseBody($request->json());
        $fields = self::coverFields($body);

        $used = $app->db->first('SELECT COUNT(*) AS count FROM quotes WHERE cover_rate_id = ?', [$id]);
        $immutableFieldsChanged =
            $existing['title'] !== $fields['title']
            || $existing['kind'] !== $fields['kind']
            || (float) $existing['sheet_width_mm'] !== (float) $fields['sheetWidthMm']
            || (float) $existing['sheet_length_mm'] !== (float) $fields['sheetLengthMm']
            || (int) $existing['price_per_sheet_toman'] !== (int) $fields['pricePerSheetToman']
            || $existing['effective_from'] !== $fields['effectiveFrom']
            || (($existing['note'] ?? '') !== ($fields['note'] ?? ''));
        if ((int) ($used['count'] ?? 0) > 0 && $immutableFieldsChanged) {
            throw AppError::conflict('این نرخ در استعلام استفاده شده و سابقه آن قابل تغییر نیست. نسخه جدید نرخ بسازید.');
        }

        $app->db->run(
            'UPDATE cover_rates SET title = ?, kind = ?, sheet_width_mm = ?, sheet_length_mm = ?, price_per_sheet_toman = ?,
               effective_from = ?, active = ?, note = ?, updated_at = ? WHERE id = ?',
            $fields['title'],
            $fields['kind'],
            $fields['sheetWidthMm'],
            $fields['sheetLengthMm'],
            $fields['pricePerSheetToman'],
            $fields['effectiveFrom'],
            $fields['active'] ? 1 : 0,
            $fields['note'],
            Util::nowIso(),
            $id,
        );

        $changes = [];
        if ((int) $existing['price_per_sheet_toman'] !== (int) $fields['pricePerSheetToman']) {
            $changes['pricePerSheetToman'] = ['from' => $existing['price_per_sheet_toman'], 'to' => $fields['pricePerSheetToman']];
        }
        if (((int) $existing['active'] === 1) !== $fields['active']) {
            $changes['active'] = $fields['active'];
        }

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_rate.update',
            'entityType' => 'cover_rate',
            'entityId' => $id,
            'details' => $changes,
        ]);

        $row = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapCoverRate($row ?? [])]);
    }

    private static function versionCover(App $app, Request $request, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('نرخ روکش یافت نشد.');
        }

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $pricePerSheetToman = $v->number('pricePerSheetToman', 'قیمت هر شیت', ['required' => true, 'min' => 0, 'max' => 1000000000, 'integer' => true]);
        $effectiveFrom = $v->isoDate('effectiveFrom', 'تاریخ مؤثر', ['required' => true]);
        $v->throwIfInvalid();

        $newId = Util::uuid();
        $timestamp = Util::nowIso();
        $app->db->tx(static function (Db $tx) use ($timestamp, $existing, $newId, $pricePerSheetToman, $effectiveFrom): void {
            $tx->run('UPDATE cover_rates SET active = 0, updated_at = ? WHERE id = ? AND active = 1', [$timestamp, $existing['id']]);
            $tx->run(
                'INSERT INTO cover_rates (id, title, kind, sheet_width_mm, sheet_length_mm, price_per_sheet_toman,
                                          effective_from, active, note, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)',
                $newId,
                $existing['title'],
                $existing['kind'],
                $existing['sheet_width_mm'],
                $existing['sheet_length_mm'],
                (float) round((float) $pricePerSheetToman),
                $effectiveFrom,
                $existing['note'],
                $timestamp,
                $timestamp,
            );
        });

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_rate.new_version',
            'entityType' => 'cover_rate',
            'entityId' => $newId,
            'details' => [
                'previousId' => $existing['id'],
                'pricePerSheetToman' => (float) round((float) $pricePerSheetToman),
                'effectiveFrom' => $effectiveFrom,
            ],
        ]);

        $row = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$newId]);
        return Response::json(['ok' => true, 'data' => Db::mapCoverRate($row ?? [])], 201);
    }

    private static function deleteCover(App $app, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('نرخ روکش یافت نشد.');
        }
        $used = $app->db->first('SELECT COUNT(*) AS count FROM quotes WHERE cover_rate_id = ?', [$id]);
        if ((int) ($used['count'] ?? 0) > 0) {
            throw AppError::conflict('این نرخ در استعلام‌ها استفاده شده و قابل حذف نیست. آن را غیرفعال کنید.');
        }
        $app->db->run('DELETE FROM cover_rates WHERE id = ?', [$id]);
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_rate.delete',
            'entityType' => 'cover_rate',
            'entityId' => $id,
            'details' => ['title' => $existing['title']],
        ]);
        return Response::json(['ok' => true, 'data' => ['deleted' => true]]);
    }

    /* ------------------------- سایزهای شیت روکش ------------------------- */

    /** @return array{widthMm:int,heightMm:int,pricePerSheetToman:?int,active:bool} */
    private static function coverSheetSizeFields(array $body, ?array $previous = null): array
    {
        $v = new Validation($body);
        $priceRaw = $body['pricePerSheetToman'] ?? null;
        $price = null;
        if (!array_key_exists('pricePerSheetToman', $body)) {
            $price = $previous['price_per_sheet_toman'] ?? null;
        } elseif ($priceRaw === null || $priceRaw === '') {
            $price = null;
        } else {
            $priceFloat = $v->number('pricePerSheetToman', 'قیمت هر شیت روکش', ['min' => 0, 'max' => 1000000000, 'integer' => true]);
            $price = $priceFloat === null ? null : (int) $priceFloat;
        }
        $fields = [
            'widthMm' => (int) ($v->number('widthMm', 'عرض شیت روکش', ['required' => true, 'min' => 1, 'max' => 5000, 'integer' => true]) ?? 0),
            'heightMm' => (int) ($v->number('heightMm', 'طول شیت روکش', ['required' => true, 'min' => 1, 'max' => 5000, 'integer' => true]) ?? 0),
            'pricePerSheetToman' => $price,
            'active' => $v->boolean('active') ?? ($previous !== null ? (int) $previous['active'] === 1 : true),
        ];
        $v->throwIfInvalid();
        return $fields;
    }

    private static function listCoverSizes(App $app, Request $request): Response
    {
        self::viewer($app);
        $includeInactive = ($request->query['includeInactive'] ?? '') === '1';
        $rows = $app->db->all(
            'SELECT * FROM cover_sheet_sizes' . ($includeInactive ? '' : ' WHERE active = 1') . ' ORDER BY active DESC, width_mm ASC, height_mm ASC',
        );
        return Response::json(['ok' => true, 'data' => array_map(static fn (array $r): array => Db::mapCoverSheetSize($r), $rows)]);
    }

    private static function createCoverSize(App $app, Request $request): Response
    {
        $auth = self::editor($app);
        $body = Util::parseBody($request->json());
        $fields = self::coverSheetSizeFields($body);
        $id = Util::uuid();
        $timestamp = Util::nowIso();
        $app->db->run(
            'INSERT INTO cover_sheet_sizes (id, width_mm, height_mm, price_per_sheet_toman, active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)',
            $id,
            $fields['widthMm'],
            $fields['heightMm'],
            $fields['pricePerSheetToman'],
            $fields['active'] ? 1 : 0,
            $timestamp,
            $timestamp,
        );
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_sheet_size.create',
            'entityType' => 'cover_sheet_size',
            'entityId' => $id,
            'details' => $fields,
        ]);
        $row = $app->db->first('SELECT * FROM cover_sheet_sizes WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapCoverSheetSize($row ?? [])], 201);
    }

    private static function putCoverSize(App $app, Request $request, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM cover_sheet_sizes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('سایز شیت روکش یافت نشد.');
        }
        $body = Util::parseBody($request->json());
        $fields = self::coverSheetSizeFields($body, $existing);
        $app->db->run(
            'UPDATE cover_sheet_sizes SET width_mm = ?, height_mm = ?, price_per_sheet_toman = ?, active = ?, updated_at = ? WHERE id = ?',
            $fields['widthMm'],
            $fields['heightMm'],
            $fields['pricePerSheetToman'],
            $fields['active'] ? 1 : 0,
            Util::nowIso(),
            $id,
        );
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_sheet_size.update',
            'entityType' => 'cover_sheet_size',
            'entityId' => $id,
            'details' => $fields,
        ]);
        $row = $app->db->first('SELECT * FROM cover_sheet_sizes WHERE id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => Db::mapCoverSheetSize($row ?? [])]);
    }

    private static function deleteCoverSize(App $app, array $params): Response
    {
        $auth = self::editor($app);
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM cover_sheet_sizes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('سایز شیت روکش یافت نشد.');
        }
        $app->db->run('DELETE FROM cover_sheet_sizes WHERE id = ?', [$id]);
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'cover_sheet_size.delete',
            'entityType' => 'cover_sheet_size',
            'entityId' => $id,
            'details' => ['widthMm' => $existing['width_mm'], 'heightMm' => $existing['height_mm']],
        ]);
        return Response::json(['ok' => true, 'data' => ['deleted' => true]]);
    }
}
