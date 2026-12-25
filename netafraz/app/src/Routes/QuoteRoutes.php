<?php
/**
 * پورت کامل routes/quotes.ts — پیش‌نمایش، لیست، جزئیات، چاپ مشتری، تحلیل کارگاه،
 * ایجاد/ویرایش پیش‌نویس، نهایی‌سازی (با snapshot)، لغو، کپی با نرخ‌های روز.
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
use HiradBox\Support\Jalaali;
use HiradBox\Support\Pricing;
use HiradBox\Support\Permissions;
use HiradBox\Support\QuoteEngine;
use HiradBox\Support\QuotePayloads;
use HiradBox\Support\QuoteSelect;
use HiradBox\Support\QuoteService;
use HiradBox\Support\Settings;
use HiradBox\Support\Util;
use HiradBox\Support\Validation;

final class QuoteRoutes
{
    public static function register(Router $router): void
    {
        $router->post('/api/quotes/preview', static fn (App $a, Request $r, array $p) => self::preview($a, $r));
        $router->get('/api/quotes', static fn (App $a, Request $r, array $p) => self::list($a, $r));
        $router->post('/api/quotes', static fn (App $a, Request $r, array $p) => self::create($a, $r));
        $router->get('/api/quotes/:id', static fn (App $a, Request $r, array $p) => self::get($a, $p));
        $router->get('/api/quotes/:id/customer-print', static fn (App $a, Request $r, array $p) => self::customerPrint($a, $p));
        $router->get('/api/quotes/:id/workshop-analysis', static fn (App $a, Request $r, array $p) => self::workshopAnalysis($a, $p));
        $router->put('/api/quotes/:id', static fn (App $a, Request $r, array $p) => self::put($a, $r, $p));
        $router->post('/api/quotes/:id/finalize', static fn (App $a, Request $r, array $p) => self::finalize($a, $r, $p));
        $router->post('/api/quotes/:id/cancel', static fn (App $a, Request $r, array $p) => self::cancel($a, $r, $p));
        $router->delete('/api/quotes/:id', static fn (App $a, Request $r, array $p) => self::remove($a, $r, $p));
        $router->post('/api/quotes/:id/duplicate', static fn (App $a, Request $r, array $p) => self::duplicate($a, $r, $p));
    }

    private static function guard(App $app, string $permission): array
    {
        return Access::requirePermission($app->authContext ?? [], $permission);
    }

    /* ------------------------------ اعتبارسنجی ------------------------------ */

    /** @return array{input: array<string,mixed>, engineInput: array<string,mixed>} */
    private static function engineInputFromQuoteInput(array $input): array
    {
        return [
            'widthMm' => $input['widthMm'],
            'lengthMm' => $input['lengthMm'],
            'baseHeightMm' => $input['baseHeightMm'],
            'lidHeightMm' => $input['lidHeightMm'],
            'quantity' => $input['quantity'],
            'extraCoverSheets' => $input['extraCoverSheets'],
            'fourColorPrintEnabled' => $input['fourColorPrintEnabled'],
            'uvEnabled' => $input['uvEnabled'],
            'uvAreaWidthCm' => $input['uvAreaWidthCm'],
            'uvAreaHeightCm' => $input['uvAreaHeightCm'],
            'uvFilmCostToman' => $input['uvFilmCostToman'],
            'servicesCostToman' => $input['servicesCostToman'],
            'printCostToman' => $input['printCostToman'],
            'accessoriesCostToman' => $input['accessoriesCostToman'],
            'otherCostToman' => $input['otherCostToman'],
            'discountToman' => $input['discountToman'],
            'profitPercent' => $input['profitPercent'],
            'taxEnabled' => $input['taxEnabled'],
            'taxPercent' => $input['taxPercent'],
            'pricingOverrides' => $input['pricingOverrides'] ?? null,
        ];
    }


    /**
     * مقادیر قیمت‌گذاریِ همین استعلام (pricingOverrides) — پورت parsePricingOverrides.
     * فیلد ناموجود یعنی پیش‌فرض تنظیمات/نرخ انتخابی.
     *
     * @return array<string,mixed>|null
     */
    private static function parsePricingOverrides(array $body, Validation $v): ?array
    {
        $raw = $body['pricingOverrides'] ?? null;
        if ($raw === null) {
            return null;
        }
        if (!is_array($raw) || array_is_list($raw)) {
            $v->failPublic('pricingOverrides', 'مقادیر قیمت‌گذاریِ این استعلام معتبر نیست.');
            return null;
        }
        $out = [];
        $num = static function (string $key, float $min, float $max, bool $integer, string $label) use ($raw, $v, &$out): void {
            if (!array_key_exists($key, $raw) || $raw[$key] === null) {
                return;
            }
            $val = $raw[$key];
            $n = is_int($val) || is_float($val) ? (float) $val : NAN;
            if (!is_finite($n) || $n < $min || $n > $max || ($integer && floor($n) !== $n)) {
                $v->failPublic('pricingOverrides.' . $key, $label . ' معتبر نیست.');
                return;
            }
            $out[$key] = $integer ? (int) $n : $n;
        };
        $num('boardTrimMm', 0, 200, false, 'حاشیه برش مقوا');
        $num('lidClearanceMm', 0, 200, false, 'لقی درب');
        $num('coverTurnInMm', 0, 500, false, 'تا خوردگی روکش');
        $num('boardWastePercent', 0, 100, false, 'درصد پرت مقوا');
        $num('coverWastePercent', 0, 100, false, 'درصد پرت روکش');
        $num('coverPaperGsm', 1, 1000, false, 'گرماژ کاغذ روکش');
        $num('coverPaperPricePerGramToman', 0, 1000000000, false, 'نرخ هر گرم کاغذ روکش');
        $num('cellophanePricePerCm2Toman', 0, 1000000, false, 'نرخ سلفون');
        $num('fourColorZincPricePerPlateToman', 0, 1000000000, true, 'قیمت هر زینک');
        $num('fourColorPrintRatePerBoxToman', 0, 1000000000, true, 'نرخ چاپ هر جعبه');
        $num('uvPricePerBoxToman', 0, 1000000000, true, 'نرخ UV هر جعبه');
        $num('uvStencilCostToman', 0, 1000000000, true, 'هزینه شابلون UV');
        $num('moldCostToman', 0, 1000000000, true, 'هزینه ساخت قالب');
        $subNum = static function (array &$target, string $field, array $sub, string $key, float $min, float $max, bool $integer, string $label) use ($v): void {
            if (!array_key_exists($key, $sub) || $sub[$key] === null) {
                return;
            }
            $val = $sub[$key];
            $n = is_int($val) || is_float($val) ? (float) $val : NAN;
            if (!is_finite($n) || $n < $min || $n > $max || ($integer && floor($n) !== $n)) {
                $v->failPublic("pricingOverrides.{$field}.{$key}", $label . ' معتبر نیست.');
                return;
            }
            $target[$key] = $integer ? (int) $n : $n;
        };
        foreach (['baseBoard', 'lidBoard'] as $field) {
            $sub = $raw[$field] ?? null;
            if ($sub === null) {
                continue;
            }
            if (!is_array($sub) || array_is_list($sub)) {
                $v->failPublic('pricingOverrides.' . $field, 'مشخصات ورق مقوای این استعلام معتبر نیست.');
                continue;
            }
            $res = [];
            $subNum($res, $field, $sub, 'sheetWidthMm', 1, 5000, true, 'عرض ورق مقوا');
            $subNum($res, $field, $sub, 'sheetLengthMm', 1, 5000, true, 'طول ورق مقوا');
            $subNum($res, $field, $sub, 'pricePerKgToman', 0, 1000000000, true, 'قیمت هر کیلو مقوا');
            $subNum($res, $field, $sub, 'sheetWeightKg', 0.0001, 500, false, 'وزن ورق مقوا');
            $subNum($res, $field, $sub, 'thicknessMm', 0, 1000, false, 'ضخامت مقوا');
            if ($res !== []) {
                $out[$field] = $res;
            }
        }
        $coverSub = $raw['cover'] ?? null;
        if ($coverSub !== null) {
            if (!is_array($coverSub) || array_is_list($coverSub)) {
                $v->failPublic('pricingOverrides.cover', 'مشخصات شیت روکشِ این استعلام معتبر نیست.');
            } else {
                $res = [];
                $subNum($res, 'cover', $coverSub, 'sheetWidthMm', 1, 5000, true, 'عرض شیت روکش');
                $subNum($res, 'cover', $coverSub, 'sheetLengthMm', 1, 5000, true, 'طول شیت روکش');
                $subNum($res, 'cover', $coverSub, 'pricePerSheetToman', 0, 1000000000, true, 'قیمت هر شیت روکش');
                if ($res !== []) {
                    $out['cover'] = $res;
                }
            }
        }
        return $out !== [] ? $out : null;
    }

    /** @return array<string,mixed>|null */
    private static function overridesFromRow(array $row): ?array
    {
        $raw = $row['pricing_overrides_json'] ?? null;
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : null;
    }

    /** @return array{input: array<string,mixed>, engineInput: array<string,mixed>} */
    private static function parseQuoteFields(array $body, array $settings): array
    {
        $v = new Validation($body);
        $customerId = $v->string('customerId', 'مشتری', ['required' => true, 'max' => 60]);
        $widthMm = $v->number('widthMm', 'عرض داخلی', ['required' => true, 'min' => 1, 'max' => 5000]);
        $lengthMm = $v->number('lengthMm', 'طول داخلی', ['required' => true, 'min' => 1, 'max' => 5000]);
        $baseHeightMm = $v->number('baseHeightMm', 'ارتفاع کفی', ['required' => true, 'min' => 1, 'max' => 2000]);
        $lidHeightMm = $v->number('lidHeightMm', 'ارتفاع درب', ['required' => true, 'min' => 1, 'max' => 2000]);
        $quantity = $v->number('quantity', 'تیراژ', ['required' => true, 'min' => 1, 'max' => 1000000, 'integer' => true]);
        $boardRateId = $v->string('boardRateId', 'نرخ مقوای کفی', ['required' => true, 'max' => 60]);
        $lidBoardRateId = $v->string('lidBoardRateId', 'نرخ مقوای در', ['max' => 60]);
        $coverRateId = $v->string('coverRateId', 'نرخ روکش', ['required' => true, 'max' => 60]);
        // مقادیر قیمت‌گذاریِ همین استعلام (قابل ویرایش در فرم)؛ خالی یعنی پیش‌فرض تنظیمات/نرخ.
        $pricingOverrides = self::parsePricingOverrides($body, $v);
        $wastePercent = $pricingOverrides['coverWastePercent'] ?? ($quantity === null
            ? 0
            : QuoteEngine::wastePercentForQuantity($quantity, $settings['boardWasteTiers']));
        $extraCoverSheets = $v->number('extraCoverSheets', 'شیت اضافه روکش', ['min' => 0, 'max' => 100000, 'integer' => true]);
        $fourColorPrintEnabled = $v->boolean('fourColorPrintEnabled');
        $uvEnabled = $v->boolean('uvEnabled');
        $uvAreaWidthCm = $v->number('uvAreaWidthCm', 'عرض سطح UV', ['min' => 0, 'max' => 5000]);
        $uvAreaHeightCm = $v->number('uvAreaHeightCm', 'طول سطح UV', ['min' => 0, 'max' => 5000]);
        $uvFilmCostToman = $v->number('uvFilmCostToman', 'مبلغ فیلم UV', ['min' => 0, 'max' => 100000000000, 'integer' => true]);
        $servicesCostToman = $v->number('servicesCostToman', 'خدمات و اجرت دستی', ['min' => 0, 'max' => 100000000000]);
        $printCostToman = $v->number('printCostToman', 'چاپ دستی اضافی', ['min' => 0, 'max' => 100000000000]);
        $accessoriesCostToman = $v->number('accessoriesCostToman', 'متعلقات', ['min' => 0, 'max' => 100000000000]);
        $otherCostToman = $v->number('otherCostToman', 'سایر هزینه‌ها', ['min' => 0, 'max' => 100000000000]);
        $discountToman = $v->number('discountToman', 'تخفیف', ['min' => 0, 'max' => 100000000000]);
        $profitPercent = $v->number('profitPercent', 'درصد سود', ['min' => 0, 'max' => 1000]);
        $taxEnabled = $v->boolean('taxEnabled');
        $taxPercent = $v->number('taxPercent', 'درصد مالیات', ['min' => 0, 'max' => 100]);
        $manualCostsConfirmed = $v->boolean('manualCostsConfirmed');
        $internalNote = $v->string('internalNote', 'توضیحات داخلی', ['max' => 2000]);
        $customerNote = $v->string('customerNote', 'توضیحات قابل نمایش', ['max' => 2000]);
        if ($uvEnabled === true && $uvFilmCostToman === null) {
            $v->failPublic('uvFilmCostToman', 'برای چاپ UV مبلغ واقعی فیلم را وارد کنید.');
        }
        $v->throwIfInvalid();

        $input = [
            'customerId' => $customerId,
            'widthMm' => $widthMm,
            'lengthMm' => $lengthMm,
            'baseHeightMm' => $baseHeightMm,
            'lidHeightMm' => $lidHeightMm,
            'quantity' => $quantity,
            'boardRateId' => $boardRateId,
            'lidBoardRateId' => $lidBoardRateId ?? $boardRateId,
            'coverRateId' => $coverRateId,
            'wastePercent' => $wastePercent,
            'pricingOverrides' => $pricingOverrides,
            'extraCoverSheets' => $extraCoverSheets ?? 0,
            'fourColorPrintEnabled' => $fourColorPrintEnabled ?? false,
            'uvEnabled' => $uvEnabled ?? false,
            'uvAreaWidthCm' => $uvAreaWidthCm ?? 0,
            'uvAreaHeightCm' => $uvAreaHeightCm ?? 0,
            'uvFilmCostToman' => $uvFilmCostToman ?? 0,
            'servicesCostToman' => $servicesCostToman ?? 0,
            'printCostToman' => $printCostToman ?? 0,
            'accessoriesCostToman' => $accessoriesCostToman ?? 0,
            'otherCostToman' => $otherCostToman ?? 0,
            'discountToman' => $discountToman ?? 0,
            'profitPercent' => $profitPercent ?? 0,
            'taxEnabled' => $taxEnabled ?? false,
            'taxPercent' => $taxPercent ?? 0,
            'manualCostsConfirmed' => $manualCostsConfirmed ?? false,
            'internalNote' => $internalNote,
            'customerNote' => $customerNote,
        ];

        $engineInput = self::engineInputFromQuoteInput($input);
        QuoteService::validateQuoteInput($engineInput);
        return ['input' => $input, 'engineInput' => $engineInput];
    }

    /** @return array{board: array<string,mixed>, cover: array<string,mixed>} */
    private static function loadMaterials(App $app, string $baseBoardRateId, string $lidBoardRateId, string $coverRateId): array
    {
        $boardRow = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$baseBoardRateId]);
        $lidBoardRow = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$lidBoardRateId]);
        $coverRow = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$coverRateId]);
        $board = $boardRow ? Db::mapBoardRate($boardRow) : null;
        $cover = $coverRow ? Db::mapCoverRate($coverRow) : null;
        $lid = $lidBoardRow ? Db::mapBoardRate($lidBoardRow) : null;
        return QuoteService::assertDualRatesUsable($board, $lid, $cover);
    }

    private static function ensureCustomer(App $app, string $customerId): void
    {
        $row = $app->db->first('SELECT * FROM customers WHERE id = ?', [$customerId]);
        if (!$row) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['customerId' => 'مشتری انتخابی یافت نشد.']);
        }
    }

    private static function loadQuoteRow(App $app, string $id): array
    {
        $row = $app->db->first(QuoteSelect::SQL . ' WHERE q.id = ?', [$id]);
        if (!$row) {
            throw AppError::notFound('استعلام یافت نشد.');
        }
        return $row;
    }

    /* -------------------------------- پیش‌نمایش ------------------------------- */

    private static function preview(App $app, Request $request): Response
    {
        self::guard($app, 'create_quotes');
        $body = Util::parseBody($request->json());
        $settings = Settings::load($app->db);
        ['input' => $input, 'engineInput' => $engineInput] = self::parseQuoteFields($body, $settings);
        self::ensureCustomer($app, (string) $input['customerId']);
        $materials = QuoteService::withMaterialOverrides(
            self::loadMaterials($app, (string) $input['boardRateId'], (string) $input['lidBoardRateId'], (string) $input['coverRateId']),
            $input['pricingOverrides'] ?? null,
        );
        $effPreview = QuoteEngine::effectivePricing(
            $input['pricingOverrides'] ?? [],
            Settings::formulaConstants($settings),
            QuoteService::materialsForEngine($materials),
            $settings,
        );
        $result = QuoteService::runEngine($engineInput, $settings, $materials);

        // داده داخلی پیش‌نمایش فقط با مجوز تحلیل کارگاه
        return Response::json([
            'ok' => true,
            'data' => QuotePayloads::buildPreviewResponse(
                $app->authContext['user'] ?? [],
                $result,
                array_merge($settings, $effPreview['settings']),
                $materials['board'],
                $materials['cover'],
                $materials['lidBoard'],
                $effPreview['constants'],
            ),
        ]);
    }

    /* ------------------------------- لیست سفارش‌ها ------------------------------ */

    private static function list(App $app, Request $request): Response
    {
        self::guard($app, 'view_quotes');
        $q = Util::jsTrim((string) ($request->query['q'] ?? ''));
        $status = $request->query['status'] ?? '';
        $from = $request->query['from'] ?? '';
        $to = $request->query['to'] ?? '';
        $page = Util::clampInt($request->query['page'] ?? null, 1, 10000, 1);
        $pageSize = Util::clampInt($request->query['pageSize'] ?? null, 1, 100, 20);
        $offset = ($page - 1) * $pageSize;

        $conditions = [];
        $params = [];

        if ($q !== '') {
            $conditions[] = "(q.number LIKE ? ESCAPE '\\\\' OR c.name LIKE ? ESCAPE '\\\\' OR c.phone LIKE ? ESCAPE '\\\\')";
            $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $q) . '%';
            $params[] = $like;
            $params[] = $like;
            $params[] = $like;
        }
        if ($status !== '' && in_array($status, ['draft', 'final', 'cancelled'], true)) {
            $conditions[] = 'q.status = ?';
            $params[] = $status;
        }
        if ($from !== '') {
            $conditions[] = 'q.created_at >= ?';
            $params[] = Util::jsDateToIso($from) ?? $from;
        }
        if ($to !== '') {
            $parsed = Util::jsDateToIso($to);
            if ($parsed !== null) {
                $dt = \DateTimeImmutable::createFromFormat('!Y-m-d\\TH:i:s.v', substr($parsed, 0, -1), new \DateTimeZone('UTC'));
                if ($dt !== false) {
                    $dt = $dt->modify('+1 day');
                    $conditions[] = 'q.created_at < ?';
                    $params[] = $dt->format('Y-m-d\\TH:i:s.') . sprintf('%03d', (int) ($dt->format('u') / 1000)) . 'Z';
                }
            }
        }

        $where = $conditions !== [] ? 'WHERE ' . implode(' AND ', $conditions) : '';
        $baseFrom = 'FROM quotes q JOIN customers c ON c.id = q.customer_id ' . $where;

        $total = $app->db->first('SELECT COUNT(*) AS count ' . $baseFrom, $params);
        $rows = $app->db->all(
            QuoteSelect::SQL . ' ' . $where . ' ORDER BY q.created_at DESC LIMIT ? OFFSET ?',
            [...$params, $pageSize, $offset],
        );

        return Response::json([
            'ok' => true,
            'data' => [
                'items' => array_map([self::class, 'mapQuoteListItem'], $rows),
                'total' => (int) ($total['count'] ?? 0),
                'page' => $page,
                'pageSize' => $pageSize,
            ],
        ]);
    }

    private static function mapQuoteListItem(array $row): array
    {
        return [
            'id' => $row['id'],
            'number' => $row['number'],
            'status' => $row['status'],
            'customerId' => $row['customer_id'],
            'customerName' => $row['customer_name'],
            'customerPhone' => $row['customer_phone'],
            'quantity' => $row['quantity'],
            'finalTotalToman' => $row['final_total_toman'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
            'finalizedAt' => $row['finalized_at'],
        ];
    }

    /* ------------------------------- جزئیات سفارش ------------------------------ */

    /** @return array<string,mixed> */
    private static function buildQuoteDetail(App $app, array $row): array
    {
        $snapshotRow = $app->db->first('SELECT * FROM quote_snapshots WHERE quote_id = ?', [$row['id']]);

        $input = self::inputFromRow($row);
        $engineInput = self::engineInputFromQuoteInput($input);
        $customerRow = $app->db->first('SELECT * FROM customers WHERE id = ?', [$row['customer_id']]);

        if ($snapshotRow) {
            $snapshot = json_decode((string) $snapshotRow['result_json'], true);
            if (!is_array($snapshot)) {
                $snapshot = [];
            }
            return [
                'quote' => self::mapQuoteBase($row, $input),
                'customer' => $customerRow ? Db::mapCustomer($customerRow) : null,
                'createdByName' => $row['created_by_name'],
                'finalizedByName' => $row['finalized_by_name'],
                'constants' => $snapshot['constants'] ?? null,
                'boardRate' => $snapshot['boardRate'] ?? null,
                'lidBoardRate' => $snapshot['lidBoardRate'] ?? ($snapshot['boardRate'] ?? null),
                'coverRate' => $snapshot['coverRate'] ?? null,
                'settings' => $snapshot['settings'] ?? null,
                'result' => $snapshot['result'] ?? null,
                'isSnapshot' => true,
            ];
        }

        // پیش‌نویس: محاسبهٔ زنده با نرخ‌های فعلی
        $settings = Settings::load($app->db);
        $input['wastePercent'] = $input['pricingOverrides']['coverWastePercent'] ?? \HiradBox\Support\QuoteEngine::wastePercentForQuantity(
            (int) $input['quantity'],
            $settings['boardWasteTiers'],
        );
        $engineInput = self::engineInputFromQuoteInput($input);
        $boardRow = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$row['board_rate_id']]);
        $lidBoardRow = $app->db->first('SELECT * FROM board_rates WHERE id = ?', [$row['lid_board_rate_id'] ?? $row['board_rate_id']]);
        $coverRow = $app->db->first('SELECT * FROM cover_rates WHERE id = ?', [$row['cover_rate_id']]);

        $effMaterials = null;
        $effDraft = null;
        if ($boardRow && $lidBoardRow && $coverRow) {
            $materials = [
                'board' => Db::mapBoardRate($boardRow),
                'baseBoard' => Db::mapBoardRate($boardRow),
                'lidBoard' => Db::mapBoardRate($lidBoardRow),
                'cover' => Db::mapCoverRate($coverRow),
            ];
            $effMaterials = QuoteService::withMaterialOverrides($materials, $input['pricingOverrides'] ?? null);
            $effDraft = QuoteEngine::effectivePricing(
                $input['pricingOverrides'] ?? [],
                Settings::formulaConstants($settings),
                QuoteService::materialsForEngine($effMaterials),
                $settings,
            );
            $result = QuoteService::runEngine($engineInput, $settings, $materials);
        } else {
            $result = self::buildUnavailableResult($engineInput);
        }

        return [
            'quote' => self::mapQuoteBase($row, $input),
            'customer' => $customerRow ? Db::mapCustomer($customerRow) : null,
            'createdByName' => $row['created_by_name'],
            'finalizedByName' => $row['finalized_by_name'],
            'constants' => $effDraft['constants'] ?? [
                'boardTrimMm' => $settings['boardTrimMm'],
                'lidClearanceMm' => $settings['lidClearanceMm'],
                'coverTurnInMm' => $settings['coverTurnInMm'],
            ],
            'boardRate' => $boardRow ? ($effMaterials['baseBoard'] ?? Db::mapBoardRate($boardRow)) : null,
            'lidBoardRate' => $lidBoardRow ? ($effMaterials['lidBoard'] ?? Db::mapBoardRate($lidBoardRow)) : null,
            'coverRate' => $coverRow ? ($effMaterials['cover'] ?? Db::mapCoverRate($coverRow)) : null,
            'settings' => $effDraft !== null ? array_merge($settings, $effDraft['settings']) : $settings,
            'result' => $result,
            'isSnapshot' => false,
        ];
    }

    /** بازسازی QuoteInput از ردیف دیتابیس (مثل منبع) */
    private static function inputFromRow(array $row): array
    {
        return [
            'customerId' => $row['customer_id'],
            'widthMm' => $row['width_mm'],
            'lengthMm' => $row['length_mm'],
            'baseHeightMm' => $row['base_height_mm'],
            'lidHeightMm' => $row['lid_height_mm'],
            'quantity' => $row['quantity'],
            'boardRateId' => $row['board_rate_id'],
            'lidBoardRateId' => $row['lid_board_rate_id'] ?? $row['board_rate_id'],
            'coverRateId' => $row['cover_rate_id'],
            'wastePercent' => $row['waste_percent'],
            'pricingOverrides' => self::overridesFromRow($row),
            'extraCoverSheets' => $row['extra_cover_sheets'],
            'fourColorPrintEnabled' => (int) $row['four_color_print_enabled'] === 1,
            'uvEnabled' => (int) $row['uv_enabled'] === 1,
            'uvAreaWidthCm' => $row['uv_area_width_cm'],
            'uvAreaHeightCm' => $row['uv_area_height_cm'],
            'uvFilmCostToman' => $row['uv_film_cost_toman'],
            'servicesCostToman' => $row['services_cost_toman'],
            'printCostToman' => $row['print_cost_toman'],
            'accessoriesCostToman' => $row['accessories_cost_toman'],
            'otherCostToman' => $row['other_cost_toman'],
            'discountToman' => $row['discount_toman'],
            'profitPercent' => $row['profit_percent'],
            'taxEnabled' => (int) $row['tax_enabled'] === 1,
            'taxPercent' => $row['tax_percent'],
            'manualCostsConfirmed' => (int) $row['manual_costs_confirmed'] === 1,
            'internalNote' => $row['internal_note'],
            'customerNote' => $row['customer_note'],
        ];
    }

    private static function mapQuoteBase(array $row, array $input): array
    {
        return [
            'id' => $row['id'],
            'number' => $row['number'],
            'status' => $row['status'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
            'finalizedAt' => $row['finalized_at'],
            'revisionOf' => $row['revision_of'],
            'revisionOfNumber' => $row['revision_of_number'],
            'customerNote' => $row['customer_note'],
            'internalNote' => $row['internal_note'],
            'finalTotalToman' => $row['final_total_toman'],
            'input' => $input,
        ];
    }

    /** اگر نرخ حذف/غیرفعال شده باشد، پیش‌نویس قدیمی همچنان نمایش داده می‌شود اما محاسبه معتبر نیست */
    private static function buildUnavailableResult(array $input): array
    {
        $zeroDims = ['baseWidthMm' => 0, 'baseLengthMm' => 0, 'lidWidthMm' => 0, 'lidLengthMm' => 0];
        $quantity = (int) $input['quantity'];
        return [
            'ok' => false,
            'errors' => ['نرخ مقوا یا روکش این پیش‌نویس دیگر در دسترس نیست. یک نرخ فعال انتخاب کنید.'],
            'dimensions' => ['board' => $zeroDims, 'cover' => $zeroDims],
            'boardPlan' => [
                'chosen' => null,
                'alternatives' => [],
                'setsWithWaste' => 0,
                'boardSheets' => 0,
                'error' => 'نرخ نامعتبر',
            ],
            'coverPlan' => [
                'sheetWidthMm' => 0,
                'sheetLengthMm' => 0,
                'pattern' => 'combined',
                'setsPerSheet' => 0,
                'basePerSheet' => 0,
                'lidPerSheet' => 0,
                'layout' => null,
                'layouts' => [],
                'wastePercent' => 100,
                'sheetsNeeded' => 0,
                'baseSheetsNeeded' => null,
                'lidSheetsNeeded' => null,
                'error' => 'نرخ نامعتبر',
            ],
            'quantities' => [
                'quantity' => $quantity,
                'wastePercent' => 0,
                'boardWastePercent' => 0,
                'piecesWithWaste' => 0,
                'boardSheets' => 0,
                'coverSheets' => 0,
                'extraCoverSheets' => 0,
                'coverPieces' => $quantity * 2,
            ],
            'pricing' => [
                'boardCostToman' => 0,
                'coverPaperCostToman' => 0,
                'cellophaneCostToman' => 0,
                'coverWasteCostToman' => 0,
                'coverCostToman' => 0,
                'materialsCostToman' => 0,
                'servicesCostToman' => 0,
                'manualPrintCostToman' => 0,
                'fourColorPrintCostToman' => 0,
                'fourColorZincCostToman' => 0,
                'uvProductionCostToman' => 0,
                'uvStencilCostToman' => 0,
                'uvFilmCostToman' => 0,
                'moldCostToman' => 0,
                'printCostToman' => 0,
                'accessoriesCostToman' => 0,
                'otherCostToman' => 0,
                'baseCostToman' => 0,
                'profitToman' => 0,
                'subtotalToman' => 0,
                'discountToman' => 0,
                'afterDiscountToman' => 0,
                'taxToman' => 0,
                'finalTotalToman' => 0,
            ],
            'totals' => ['finalTotalToman' => 0, 'finalTotalRial' => 0, 'unitPriceToman' => 0, 'unitPriceRial' => 0],
            'chosenBoardPlan' => null,
            'warnings' => [],
        ];
    }

    /* ------------------------- درخواست‌های خواندنی ------------------------- */

    private static function get(App $app, array $params): Response
    {
        self::guard($app, 'view_quotes');
        $row = self::loadQuoteRow($app, (string) $params['id']);
        $customerRow = $app->db->first('SELECT * FROM customers WHERE id = ?', [$row['customer_id']]);
        $settings = Settings::load($app->db);
        return Response::json([
            'ok' => true,
            'data' => [
                'quote' => QuotePayloads::toQuotePublicFields($row),
                'customer' => $customerRow ? Db::mapCustomer($customerRow) : null,
                'createdByName' => $row['created_by_name'],
                'finalizedByName' => $row['finalized_by_name'],
                'validityDays' => $settings['quoteValidityDays'],
            ],
        ]);
    }

    /** پیش‌فاکتور مشتری — فقط مبلغ نهایی، بدون هیچ داده داخلی */
    /** جزئیات پیش‌فاکتور مشتری طبق تنظیمات مدیر — پورت buildCustomerInvoice */
    private static function buildCustomerInvoice(App $app, array $row, array $settings): array
    {
        $empty = [
            'detailEnabled' => (bool) ($settings['invoiceDetailEnabled'] ?? false),
            'lines' => [],
            'baseCostToman' => 0,
            'profitToman' => 0,
            'discountToman' => 0,
            'taxToman' => 0,
            'showProfit' => (bool) ($settings['invoiceShowProfit'] ?? false),
            'showDiscount' => (bool) ($settings['invoiceShowDiscount'] ?? true),
            'showTax' => (bool) ($settings['invoiceShowTax'] ?? true),
        ];
        if (empty($settings['invoiceDetailEnabled']) || ($row['status'] ?? '') !== 'final') {
            return $empty;
        }
        $snap = $app->db->first('SELECT result_json FROM quote_snapshots WHERE quote_id = ?', [$row['id']]);
        if (!$snap || !isset($snap['result_json']) || !is_string($snap['result_json']) || $snap['result_json'] === '') {
            return $empty;
        }
        $payload = json_decode($snap['result_json'], true);
        $pricing = is_array($payload) ? ($payload['result']['pricing'] ?? null) : null;
        if (!is_array($pricing)) {
            return $empty;
        }
        $defs = [
            ['board', 'مقوا', 'boardCostToman', 'invoiceShowBoard'],
            ['coverPaper', 'کاغذ/روکش', 'coverPaperCostToman', 'invoiceShowCoverPaper'],
            ['cellophane', 'سلفون', 'cellophaneCostToman', 'invoiceShowCellophane'],
            ['coverWaste', 'پرت کاغذ و سلفون', 'coverWasteCostToman', 'invoiceShowCoverWaste'],
            ['services', 'خدمات و اجرت دستی', 'servicesCostToman', 'invoiceShowServices'],
            ['fourColorPrint', 'چاپ چهاررنگ (تیراژی)', 'fourColorPrintCostToman', 'invoiceShowFourColorPrint'],
            ['zinc', 'چهار زینک چاپ', 'fourColorZincCostToman', 'invoiceShowZinc'],
            ['uvProduction', 'چاپ UV (تیراژی)', 'uvProductionCostToman', 'invoiceShowUvProduction'],
            ['uvStencil', 'شابلون UV', 'uvStencilCostToman', 'invoiceShowUvStencil'],
            ['uvFilm', 'فیلم UV (مبلغ دستی سفارش)', 'uvFilmCostToman', 'invoiceShowUvFilm'],
            ['manualPrint', 'چاپ/سلفون دستی اضافی', 'manualPrintCostToman', 'invoiceShowManualPrint'],
            ['mold', 'قالب', 'moldCostToman', 'invoiceShowMold'],
            ['accessories', 'متعلقات دستی', 'accessoriesCostToman', 'invoiceShowAccessories'],
            ['other', 'سایر هزینه‌ها', 'otherCostToman', 'invoiceShowOther'],
        ];
        $lines = [];
        foreach ($defs as [$key, $label, $field, $toggle]) {
            $amount = $pricing[$field] ?? 0;
            if (!empty($settings[$toggle]) && (float) $amount !== 0.0) {
                $lines[] = ['key' => $key, 'label' => $label, 'amountToman' => $amount];
            }
        }
        return [
            'detailEnabled' => true,
            'lines' => $lines,
            'baseCostToman' => $pricing['baseCostToman'] ?? 0,
            'profitToman' => $pricing['profitToman'] ?? 0,
            'discountToman' => $pricing['discountToman'] ?? 0,
            'taxToman' => $pricing['taxToman'] ?? 0,
            'showProfit' => (bool) ($settings['invoiceShowProfit'] ?? false),
            'showDiscount' => (bool) ($settings['invoiceShowDiscount'] ?? true),
            'showTax' => (bool) ($settings['invoiceShowTax'] ?? true),
        ];
    }

    private static function customerPrint(App $app, array $params): Response
    {
        self::guard($app, 'print_customer_quote');
        $row = self::loadQuoteRow($app, (string) $params['id']);
        $customerRow = $app->db->first('SELECT * FROM customers WHERE id = ?', [$row['customer_id']]);
        $settings = Settings::load($app->db);
        $finalTotalToman = $row['final_total_toman'] ?? 0;
        $invoice = self::buildCustomerInvoice($app, $row, $settings);
        return Response::json([
            'ok' => true,
            'data' => [
                'quote' => [
                    'id' => $row['id'],
                    'number' => $row['number'],
                    'status' => $row['status'],
                    'createdAt' => $row['created_at'],
                    'updatedAt' => $row['updated_at'],
                    'finalizedAt' => $row['finalized_at'],
                    'revisionOf' => $row['revision_of'],
                    'revisionOfNumber' => $row['revision_of_number'],
                    'customerNote' => $row['customer_note'],
                    'finalTotalToman' => $row['final_total_toman'],
                    'box' => [
                        'widthMm' => $row['width_mm'],
                        'lengthMm' => $row['length_mm'],
                        'baseHeightMm' => $row['base_height_mm'],
                        'lidHeightMm' => $row['lid_height_mm'],
                        'quantity' => $row['quantity'],
                    ],
                ],
                'customer' => $customerRow ? Db::mapCustomer($customerRow) : null,
                'createdByName' => $row['created_by_name'],
                'finalizedByName' => $row['finalized_by_name'],
                'validityDays' => $settings['quoteValidityDays'],
                'company' => [
                    'name' => $settings['companyName'],
                    'phone' => $settings['companyPhone'],
                    'address' => $settings['companyAddress'],
                    'nationalId' => $settings['companyNationalId'],
                    'note' => $settings['companyNote'],
                ],
                'totals' => [
                    'finalTotalToman' => $finalTotalToman,
                    'unitPriceToman' => $row['quantity'] > 0 ? Pricing::jsRound($finalTotalToman / $row['quantity']) : 0,
                ],
                'invoice' => $invoice,
            ],
        ]);
    }

    /** برگهٔ تحلیل کارگاه — تمام اطلاعات داخلی؛ فقط با مجوز اختصاصی */
    private static function workshopAnalysis(App $app, array $params): Response
    {
        self::guard($app, 'view_workshop_analysis');
        $row = self::loadQuoteRow($app, (string) $params['id']);
        return Response::json(['ok' => true, 'data' => self::buildQuoteDetail($app, $row)]);
    }

    /* ------------------------------ ایجاد استعلام ----------------------------- */

    private static function insertQuote(App $app, array $params): string
    {
        $input = $params['input'];
        $userId = $params['userId'];
        $status = $params['status'];
        $id = Util::uuid();
        $now = Util::nowIso();
        $year = Jalaali::toJalaliParts($now)['year'];
        $number = $app->db->nextQuoteNumber((string) $year);

        $app->db->run(
            'INSERT INTO quotes (
               id, number, status, customer_id, created_by, finalized_by,
               width_mm, length_mm, base_height_mm, lid_height_mm, quantity,
               board_rate_id, lid_board_rate_id, cover_rate_id, waste_percent, extra_cover_sheets,
               four_color_print_enabled, uv_enabled, uv_area_width_cm, uv_area_height_cm, uv_film_cost_toman,
               services_cost_toman, print_cost_toman, accessories_cost_toman, other_cost_toman,
               discount_toman, profit_percent, tax_enabled, tax_percent, manual_costs_confirmed,
               internal_note, customer_note, final_total_toman, revision_of, created_at, updated_at, finalized_at, pricing_overrides_json
             ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
            [
                $id,
                $number,
                $status,
                $input['customerId'],
                $userId,
                $input['widthMm'],
                $input['lengthMm'],
                $input['baseHeightMm'],
                $input['lidHeightMm'],
                $input['quantity'],
                $input['boardRateId'],
                $input['lidBoardRateId'] ?? $input['boardRateId'],
                $input['coverRateId'],
                $input['wastePercent'],
                $input['extraCoverSheets'],
                $input['fourColorPrintEnabled'] ? 1 : 0,
                $input['uvEnabled'] ? 1 : 0,
                $input['uvAreaWidthCm'],
                $input['uvAreaHeightCm'],
                $input['uvFilmCostToman'],
                $input['servicesCostToman'],
                $input['printCostToman'],
                $input['accessoriesCostToman'],
                $input['otherCostToman'],
                $input['discountToman'],
                $input['profitPercent'],
                $input['taxEnabled'] ? 1 : 0,
                $input['taxPercent'],
                $input['manualCostsConfirmed'] ? 1 : 0,
                $input['internalNote'],
                $input['customerNote'],
                null,
                $params['revisionOf'] ?? null,
                $now,
                $now,
                json_encode($input['pricingOverrides'] ?? null, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ],
        );

        return $id;
    }

    private static function create(App $app, Request $request): Response
    {
        $auth = self::guard($app, 'create_quotes');
        $body = Util::parseBody($request->json());
        $settings = Settings::load($app->db);
        ['input' => $input] = self::parseQuoteFields($body, $settings);
        QuoteService::assertCoverSheetSizeChosen($input['pricingOverrides'] ?? null);
        self::ensureCustomer($app, (string) $input['customerId']);

        $id = self::insertQuote($app, [
            'input' => $input,
            'userId' => $auth['user']['id'],
            'status' => 'draft',
        ]);

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'quote.create_draft',
            'entityType' => 'quote',
            'entityId' => $id,
            'details' => ['customerId' => $input['customerId'], 'quantity' => $input['quantity']],
        ]);

        $row = $app->db->first(QuoteSelect::SQL . ' WHERE q.id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => QuotePayloads::toQuoteMutationResponse($row ?? [])], 201);
    }

    /* ----------------------------- ویرایش پیش‌نویس ---------------------------- */

    private static function put(App $app, Request $request, array $params): Response
    {
        $auth = self::guard($app, 'edit_drafts');
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM quotes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('استعلام یافت نشد.');
        }
        if ($existing['status'] === 'final') {
            throw AppError::conflict('استعلام نهایی‌شده قابل ویرایش مستقیم نیست. برای اصلاح، از آن کپی بگیرید.');
        }
        if ($existing['status'] === 'cancelled') {
            throw AppError::conflict('استعلام لغوشده قابل ویرایش نیست.');
        }

        $body = Util::parseBody($request->json());
        $settings = Settings::load($app->db);
        ['input' => $input] = self::parseQuoteFields($body, $settings);
        QuoteService::assertCoverSheetSizeChosen($input['pricingOverrides'] ?? null);
        self::ensureCustomer($app, (string) $input['customerId']);

        $app->db->run(
            'UPDATE quotes SET customer_id = ?, width_mm = ?, length_mm = ?, base_height_mm = ?, lid_height_mm = ?, quantity = ?,
               board_rate_id = ?, lid_board_rate_id = ?, cover_rate_id = ?, waste_percent = ?, extra_cover_sheets = ?,
               four_color_print_enabled = ?, uv_enabled = ?, uv_area_width_cm = ?, uv_area_height_cm = ?, uv_film_cost_toman = ?,
               services_cost_toman = ?, print_cost_toman = ?, accessories_cost_toman = ?, other_cost_toman = ?,
               discount_toman = ?, profit_percent = ?, tax_enabled = ?, tax_percent = ?, manual_costs_confirmed = ?,
               internal_note = ?, customer_note = ?, pricing_overrides_json = ?, updated_at = ?
             WHERE id = ?',
            [
                $input['customerId'],
                $input['widthMm'],
                $input['lengthMm'],
                $input['baseHeightMm'],
                $input['lidHeightMm'],
                $input['quantity'],
                $input['boardRateId'],
                $input['lidBoardRateId'] ?? $input['boardRateId'],
                $input['coverRateId'],
                $input['wastePercent'],
                $input['extraCoverSheets'],
                $input['fourColorPrintEnabled'] ? 1 : 0,
                $input['uvEnabled'] ? 1 : 0,
                $input['uvAreaWidthCm'],
                $input['uvAreaHeightCm'],
                $input['uvFilmCostToman'],
                $input['servicesCostToman'],
                $input['printCostToman'],
                $input['accessoriesCostToman'],
                $input['otherCostToman'],
                $input['discountToman'],
                $input['profitPercent'],
                $input['taxEnabled'] ? 1 : 0,
                $input['taxPercent'],
                $input['manualCostsConfirmed'] ? 1 : 0,
                $input['internalNote'],
                $input['customerNote'],
                json_encode($input['pricingOverrides'] ?? null, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                Util::nowIso(),
                $id,
            ],
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'quote.update_draft',
            'entityType' => 'quote',
            'entityId' => $id,
            'details' => ['quantity' => $input['quantity']],
        ]);

        $row = $app->db->first(QuoteSelect::SQL . ' WHERE q.id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => QuotePayloads::toQuoteMutationResponse($row ?? [])]);
    }

    /* ------------------------------ نهایی‌سازی ------------------------------- */

    private static function finalize(App $app, Request $request, array $params): Response
    {
        $auth = self::guard($app, 'finalize_quotes');
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM quotes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('استعلام یافت نشد.');
        }
        if ($existing['status'] === 'final') {
            throw AppError::conflict('این استعلام قبلاً نهایی شده است.');
        }
        if ($existing['status'] === 'cancelled') {
            throw AppError::conflict('استعلام لغوشده قابل نهایی‌سازی نیست.');
        }
        if ((int) $existing['manual_costs_confirmed'] !== 1) {
            throw AppError::validation(
                'برای نهایی‌سازی باید تأیید کنید که هزینه‌های دستی و خدمات بررسی شده است.',
                ['manualCostsConfirmed' => 'این تأیید الزامی است. سفارش فقط به‌صورت پیش‌نویس ذخیره می‌شود.'],
            );
        }

        $quoteInput = self::inputFromRow($existing);
        $engineInput = self::engineInputFromQuoteInput($quoteInput);
        QuoteService::validateQuoteInput($engineInput);

        $settings = Settings::load($app->db);
        $materials = QuoteService::withMaterialOverrides(
            self::loadMaterials($app, (string) $existing['board_rate_id'], (string) ($existing['lid_board_rate_id'] ?? $existing['board_rate_id']), (string) $existing['cover_rate_id']),
            $quoteInput['pricingOverrides'] ?? null,
        );
        $result = QuoteService::runEngine($engineInput, $settings, $materials);

        if (!$result['ok']) {
            throw AppError::validation('امکان نهایی‌سازی وجود ندارد.', [
                'calculation' => implode(' ', $result['errors']),
            ]);
        }

        $timestamp = Util::nowIso();
        $effFinal = QuoteEngine::effectivePricing(
            $quoteInput['pricingOverrides'] ?? [],
            Settings::formulaConstants($settings),
            QuoteService::materialsForEngine($materials),
            $settings,
        );
        $snapshotPayload = [
            'boardRate' => $materials['baseBoard'],
            'lidBoardRate' => $materials['lidBoard'],
            'coverRate' => $materials['cover'],
            'settings' => array_merge($settings, $effFinal['settings']),
            'constants' => $effFinal['constants'],
            'pricingOverrides' => $quoteInput['pricingOverrides'] ?? null,
            'result' => $result,
        ];
        $jsonFlags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;

        // batch منبع → تراکنش (اتمیک)
        $app->db->tx(static function (Db $tx) use ($id, $auth, $timestamp, $result, $snapshotPayload, $jsonFlags): void {
            $tx->run(
                "UPDATE quotes SET status = 'final', finalized_by = ?, finalized_at = ?, final_total_toman = ?, waste_percent = ?, updated_at = ?
                 WHERE id = ? AND status = 'draft'",
                [
                    $auth['user']['id'],
                    $timestamp,
                    $result['totals']['finalTotalToman'],
                    $result['quantities']['wastePercent'],
                    $timestamp,
                    $id,
                ],
            );
            $tx->run(
                'INSERT INTO quote_snapshots (id, quote_id, formulas_json, board_rate_json, cover_rate_json, settings_json, result_json, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   formulas_json = VALUES(formulas_json),
                   board_rate_json = VALUES(board_rate_json),
                   cover_rate_json = VALUES(cover_rate_json),
                   settings_json = VALUES(settings_json),
                   result_json = VALUES(result_json),
                   created_at = VALUES(created_at)',
                [
                    Util::uuid(),
                    $id,
                    json_encode($snapshotPayload['constants'], $jsonFlags),
                    json_encode($snapshotPayload['boardRate'], $jsonFlags),
                    json_encode($snapshotPayload['coverRate'], $jsonFlags),
                    json_encode($snapshotPayload['settings'], $jsonFlags),
                    json_encode($snapshotPayload, $jsonFlags),
                    $timestamp,
                ],
            );
        });

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'quote.finalize',
            'entityType' => 'quote',
            'entityId' => $id,
            'details' => [
                'number' => $existing['number'],
                'finalTotalToman' => $result['totals']['finalTotalToman'],
                'constants' => $snapshotPayload['constants'],
                'boardRateId' => $materials['board']['id'],
                'coverRateId' => $materials['cover']['id'],
                'boardSheets' => $result['quantities']['boardSheets'],
                'coverSheets' => $result['quantities']['coverSheets'],
            ],
        ]);

        $row = $app->db->first(QuoteSelect::SQL . ' WHERE q.id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => QuotePayloads::toQuoteMutationResponse($row ?? [])]);
    }

    /* -------------------------------- لغو ----------------------------------- */

    private static function cancel(App $app, Request $request, array $params): Response
    {
        $auth = self::guard($app, 'cancel_quotes');
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM quotes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('استعلام یافت نشد.');
        }
        if ($existing['status'] === 'cancelled') {
            throw AppError::conflict('این استعلام قبلاً لغو شده است.');
        }

        $app->db->run("UPDATE quotes SET status = 'cancelled', updated_at = ? WHERE id = ?", [Util::nowIso(), $id]);
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'quote.cancel',
            'entityType' => 'quote',
            'entityId' => $id,
            'details' => ['number' => $existing['number'], 'previousStatus' => $existing['status']],
        ]);

        $row = $app->db->first(QuoteSelect::SQL . ' WHERE q.id = ?', [$id]);
        return Response::json(['ok' => true, 'data' => QuotePayloads::toQuoteMutationResponse($row ?? [])]);
    }

    /* -------------------------------- حذف کامل --------------------------------- */

    private static function remove(App $app, Request $request, array $params): Response
    {
        $auth = self::guard($app, 'delete_quotes');
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM quotes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('استعلام یافت نشد.');
        }

        // snapshot با ON DELETE CASCADE حذف می‌شود؛ ارجاع‌های revision_of با SET NULL خنثی می‌شوند
        $app->db->run('DELETE FROM quotes WHERE id = ?', [$id]);
        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'quote.delete',
            'entityType' => 'quote',
            'entityId' => $id,
            'details' => [
                'number' => $existing['number'],
                'previousStatus' => $existing['status'],
                'finalTotalToman' => $existing['final_total_toman'] ?? null,
            ],
        ]);
        return Response::json(['ok' => true, 'data' => ['deleted' => true]]);
    }

    /* --------------------- کپی به پیش‌نویس جدید با نرخ‌های روز --------------------- */

    private static function duplicate(App $app, Request $request, array $params): Response
    {
        $auth = self::guard($app, 'create_quotes');
        $id = (string) $params['id'];
        $existing = $app->db->first('SELECT * FROM quotes WHERE id = ?', [$id]);
        if (!$existing) {
            throw AppError::notFound('استعلام یافت نشد.');
        }

        // نرخ‌های فعال فعلی؛ اگر نرخ قبلی هنوز فعال است از همان استفاده می‌شود
        $boardRow = $app->db->first('SELECT * FROM board_rates WHERE id = ? AND active = 1', [$existing['board_rate_id']]);
        $fallbackBoard = $app->db->first(
            'SELECT * FROM board_rates WHERE active = 1 ORDER BY effective_from DESC, created_at DESC LIMIT 1',
        );
        $lidBoardRow = $app->db->first('SELECT * FROM board_rates WHERE id = ? AND active = 1', [$existing['lid_board_rate_id'] ?? $existing['board_rate_id']]);
        $coverRow = $app->db->first('SELECT * FROM cover_rates WHERE id = ? AND active = 1', [$existing['cover_rate_id']]);
        $fallbackCover = $app->db->first(
            'SELECT * FROM cover_rates WHERE active = 1 ORDER BY effective_from DESC, created_at DESC LIMIT 1',
        );

        $board = $boardRow ?? $fallbackBoard;
        $lidBoard = $lidBoardRow ?? $fallbackBoard;
        $cover = $coverRow ?? $fallbackCover;
        if (!$board || !$lidBoard || !$cover) {
            throw AppError::conflict('برای ساخت پیش‌نویس جدید حداقل یک نرخ فعال مقوا و یک نرخ فعال روکش لازم است.');
        }

        $settings = Settings::load($app->db);
        $input = self::inputFromRow($existing);
        $input['boardRateId'] = $board['id'];
        $input['lidBoardRateId'] = $lidBoard['id'];
        $input['coverRateId'] = $cover['id'];
        $input['wastePercent'] = \HiradBox\Support\QuoteEngine::wastePercentForQuantity(
            (int) $existing['quantity'],
            $settings['boardWasteTiers'],
        );
        // استعلام‌های قدیمی بدون سایز صریح: سایز نرخ روکشِ جدید کپی می‌شود تا پیش‌نویس جدید ذخیره شود
        $dupCover = is_array($input['pricingOverrides']['cover'] ?? null) ? $input['pricingOverrides']['cover'] : [];
        if (!isset($dupCover['sheetWidthMm']) || !isset($dupCover['sheetLengthMm'])) {
            $dupCover['sheetWidthMm'] = $cover['sheet_width_mm'];
            $dupCover['sheetLengthMm'] = $cover['sheet_length_mm'];
            $input['pricingOverrides']['cover'] = $dupCover;
        }
        // نرخ‌ها و شرایط نسخهٔ جدید باید دوباره توسط پرسنل بررسی شوند
        $input['manualCostsConfirmed'] = false;
        $input['internalNote'] = 'کپی از ' . $existing['number'];
        $input['customerNote'] = $existing['customer_note'];

        $newId = self::insertQuote($app, [
            'input' => $input,
            'userId' => $auth['user']['id'],
            'status' => 'draft',
            'revisionOf' => $existing['id'],
        ]);

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'quote.duplicate',
            'entityType' => 'quote',
            'entityId' => $newId,
            'details' => ['from' => $existing['number'], 'boardRateId' => $board['id'], 'coverRateId' => $cover['id']],
        ]);

        $row = $app->db->first(QuoteSelect::SQL . ' WHERE q.id = ?', [$newId]);
        return Response::json(['ok' => true, 'data' => QuotePayloads::toQuoteMutationResponse($row ?? [])], 201);
    }
}
