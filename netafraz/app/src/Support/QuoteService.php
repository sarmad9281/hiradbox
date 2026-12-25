<?php
/**
 * سرویس استعلام — پورت src/worker/lib/quote-service.ts
 * بارگذاری نرخ‌ها، بررسی قابل استفاده بودن، اجرای موتور، اعتبارسنجی منطقی ورودی.
 */
declare(strict_types=1);

namespace HiradBox\Support;

use HiradBox\AppError;
use HiradBox\Db;

final class QuoteService
{
    /** @return array<string,mixed>|null */
    public static function loadRate(Db $db, string $table, string $id): ?array
    {
        if ($table === 'board_rates') {
            $row = $db->first('SELECT * FROM board_rates WHERE id = ?', [$id]);
            return $row ? Db::mapBoardRate($row) : null;
        }
        $row = $db->first('SELECT * FROM cover_rates WHERE id = ?', [$id]);
        return $row ? Db::mapCoverRate($row) : null;
    }

    /**
     * @param array<string,mixed>|null $board
     * @param array<string,mixed>|null $cover
     * @return array{board: array<string,mixed>, cover: array<string,mixed>}
     */
    public static function assertRateUsable(?array $board, ?array $cover): array
    {
        if ($board === null) {
            throw AppError::validation('نرخ مقوا معتبر نیست.', ['boardRateId' => 'نرخ مقوای انتخابی یافت نشد.']);
        }
        if (empty($board['active'])) {
            throw AppError::validation('نرخ مقوا معتبر نیست.', [
                'boardRateId' => 'نرخ مقوای انتخابی غیرفعال است. یک نرخ فعال انتخاب کنید.',
            ]);
        }
        if (!(($board['pricePerKgToman'] ?? 0) > 0) || !(($board['sheetWeightKg'] ?? 0) > 0)
            || ($board['sheetWidthMm'] ?? 0) <= 0 || ($board['sheetLengthMm'] ?? 0) <= 0) {
            throw AppError::validation('نرخ مقوا معتبر نیست.', [
                'boardRateId' => 'نرخ مقوای انتخابی کامل نیست (قیمت، وزن و ابعاد ورق باید ثبت شده باشد).',
            ]);
        }
        if ($cover === null) {
            throw AppError::validation('نرخ روکش معتبر نیست.', ['coverRateId' => 'نرخ روکش انتخابی یافت نشد.']);
        }
        if (empty($cover['active'])) {
            throw AppError::validation('نرخ روکش معتبر نیست.', [
                'coverRateId' => 'نرخ روکش انتخابی غیرفعال است. یک نرخ فعال انتخاب کنید.',
            ]);
        }
        $needsPrice = $cover['kind'] !== 'glossy' && !(($cover['pricePerSheetToman'] ?? 0) > 0);
        if ($needsPrice || ($cover['sheetWidthMm'] ?? 0) <= 0 || ($cover['sheetLengthMm'] ?? 0) <= 0) {
            throw AppError::validation('نرخ روکش معتبر نیست.', [
                'coverRateId' => 'نرخ روکش انتخابی کامل نیست (برای غیرگلاسه قیمت و برای همه انواع ابعاد شیت لازم است).',
            ]);
        }
        return ['board' => $board, 'baseBoard' => $board, 'lidBoard' => $board, 'cover' => $cover];
    }

    public static function assertDualRatesUsable(?array $base, ?array $lid, ?array $cover): array
    {
        $baseMaterials = self::assertRateUsable($base, $cover);
        self::assertRateUsable($lid, $cover);
        return ['board' => $base, 'baseBoard' => $base, 'lidBoard' => $lid, 'cover' => $cover];
    }

    /** برش نرخ‌ها به شکل مورد انتظار موتور */
    public static function materialsForEngine(array $materials): array
    {
        return [
            'board' => [
                'id' => $materials['board']['id'],
                'title' => $materials['board']['title'],
                'thicknessMm' => $materials['board']['thicknessMm'],
                'sheetWidthMm' => $materials['board']['sheetWidthMm'],
                'sheetLengthMm' => $materials['board']['sheetLengthMm'],
                'pricePerKgToman' => $materials['board']['pricePerKgToman'],
                'sheetWeightKg' => $materials['board']['sheetWeightKg'],
                'moldCostToman' => $materials['board']['moldCostToman'] ?? 0,
            ],
            'baseBoard' => [
                'id' => $materials['baseBoard']['id'], 'title' => $materials['baseBoard']['title'],
                'thicknessMm' => $materials['baseBoard']['thicknessMm'], 'sheetWidthMm' => $materials['baseBoard']['sheetWidthMm'],
                'sheetLengthMm' => $materials['baseBoard']['sheetLengthMm'], 'pricePerKgToman' => $materials['baseBoard']['pricePerKgToman'],
                'sheetWeightKg' => $materials['baseBoard']['sheetWeightKg'],
                'moldCostToman' => $materials['baseBoard']['moldCostToman'] ?? 0,
            ],
            'lidBoard' => [
                'id' => $materials['lidBoard']['id'], 'title' => $materials['lidBoard']['title'],
                'thicknessMm' => $materials['lidBoard']['thicknessMm'], 'sheetWidthMm' => $materials['lidBoard']['sheetWidthMm'],
                'sheetLengthMm' => $materials['lidBoard']['sheetLengthMm'], 'pricePerKgToman' => $materials['lidBoard']['pricePerKgToman'],
                'sheetWeightKg' => $materials['lidBoard']['sheetWeightKg'],
            ],
            'cover' => [
                'id' => $materials['cover']['id'],
                'title' => $materials['cover']['title'],
                'kind' => $materials['cover']['kind'],
                'sheetWidthMm' => $materials['cover']['sheetWidthMm'],
                'sheetLengthMm' => $materials['cover']['sheetLengthMm'],
                'pricePerSheetToman' => $materials['cover']['pricePerSheetToman'],
            ],
        ];
    }


    /** اعمال overrideهای موادِ همین استعلام روی نرخ‌های انتخابی (نمایش و snapshot) — پورت withMaterialOverrides */
    public static function withMaterialOverrides(array $materials, ?array $overrides): array
    {
        if ($overrides === null || $overrides === []) {
            return $materials;
        }
        $applyBoard = static function (array $rate, mixed $over): array {
            if (!is_array($over)) {
                return $rate;
            }
            foreach (['sheetWidthMm', 'sheetLengthMm', 'pricePerKgToman', 'sheetWeightKg', 'thicknessMm', 'moldCostToman'] as $key) {
                if (isset($over[$key])) {
                    $rate[$key] = $over[$key];
                }
            }
            return $rate;
        };
        $baseBoard = $applyBoard($materials['baseBoard'], $overrides['baseBoard'] ?? null);
        $lidBoard = $applyBoard($materials['lidBoard'], $overrides['lidBoard'] ?? null);
        $cover = $materials['cover'];
        if (isset($overrides['cover']) && is_array($overrides['cover'])) {
            foreach (['sheetWidthMm', 'sheetLengthMm', 'pricePerSheetToman'] as $key) {
                if (isset($overrides['cover'][$key])) {
                    $cover[$key] = $overrides['cover'][$key];
                }
            }
        }
        return ['board' => $baseBoard, 'baseBoard' => $baseBoard, 'lidBoard' => $lidBoard, 'cover' => $cover];
    }

    /** @return array<string,mixed> QuoteEngineResult */
    public static function runEngine(array $input, array $settings, array $materials): array
    {
        return QuoteEngine::computeQuote(
            $input,
            Settings::formulaConstants($settings),
            self::materialsForEngine($materials),
            $settings,
        );
    }

    /** اعتبارسنجی منطقی ورودی‌های سفارش — پورت validateQuoteInput */
    /** ذخیره استعلام باید با سایز شیت روکشِ صریحِ انتخاب‌شده باشد (پیش‌نمایش مستثنی است). */
    public static function assertCoverSheetSizeChosen(?array $overrides): void
    {
        $cover = is_array($overrides) ? ($overrides['cover'] ?? null) : null;
        if (!is_array($cover) || !isset($cover['sheetWidthMm']) || !isset($cover['sheetLengthMm'])) {
            throw AppError::validation('سایز شیت روکش انتخاب نشده است.', [
                'pricingOverrides.cover.sheetWidthMm' => 'سایز شیت روکش را انتخاب کنید.',
            ]);
        }
    }

    public static function validateQuoteInput(array $input): void
    {
        $fields = [];
        if (!(($input['widthMm'] ?? 0) > 0)) {
            $fields['widthMm'] = 'عرض جعبه باید بزرگ‌تر از صفر باشد.';
        }
        if (!(($input['lengthMm'] ?? 0) > 0)) {
            $fields['lengthMm'] = 'طول جعبه باید بزرگ‌تر از صفر باشد.';
        }
        if (!(($input['baseHeightMm'] ?? 0) > 0)) {
            $fields['baseHeightMm'] = 'ارتفاع کفی باید بزرگ‌تر از صفر باشد.';
        }
        if (!(($input['lidHeightMm'] ?? 0) > 0)) {
            $fields['lidHeightMm'] = 'ارتفاع درب باید بزرگ‌تر از صفر باشد.';
        }
        $quantity = $input['quantity'] ?? NAN;
        if (!self::isJsInt($quantity) || $quantity <= 0) {
            $fields['quantity'] = 'تیراژ باید عدد صحیح مثبت باشد.';
        }
        if ($quantity > 1000000) {
            $fields['quantity'] = 'تیراژ بیش از حد مجاز است.';
        }
        $extra = $input['extraCoverSheets'] ?? NAN;
        if (!self::isJsInt($extra) || $extra < 0) {
            $fields['extraCoverSheets'] = 'تعداد شیت اضافه روکش باید عدد صحیح نامنفی باشد.';
        }
        if (($input['profitPercent'] ?? 0) < -100 || ($input['profitPercent'] ?? 0) > 1000) {
            $fields['profitPercent'] = 'درصد سود نامعتبر است.';
        }
        if (($input['taxPercent'] ?? 0) < 0 || ($input['taxPercent'] ?? 0) > 100) {
            $fields['taxPercent'] = 'درصد مالیات باید بین ۰ تا ۱۰۰ باشد.';
        }
        if (!is_finite((float) ($input['uvAreaWidthCm'] ?? NAN)) || $input['uvAreaWidthCm'] < 0) {
            $fields['uvAreaWidthCm'] = 'عرض سطح UV معتبر نیست.';
        }
        if (!is_finite((float) ($input['uvAreaHeightCm'] ?? NAN)) || $input['uvAreaHeightCm'] < 0) {
            $fields['uvAreaHeightCm'] = 'طول سطح UV معتبر نیست.';
        }
        if (!empty($input['uvEnabled']) && ($input['uvAreaWidthCm'] ?? 0) <= 0) {
            $fields['uvAreaWidthCm'] = 'عرض سطح UV باید بیشتر از صفر باشد.';
        }
        if (!empty($input['uvEnabled']) && ($input['uvAreaHeightCm'] ?? 0) <= 0) {
            $fields['uvAreaHeightCm'] = 'طول سطح UV باید بیشتر از صفر باشد.';
        }
        if (!isset($input['uvFilmCostToman']) || !is_numeric($input['uvFilmCostToman']) || (float) $input['uvFilmCostToman'] < 0) {
            $fields['uvFilmCostToman'] = 'مبلغ فیلم UV معتبر نیست.';
        }
        foreach ([
            'servicesCostToman',
            'printCostToman',
            'uvFilmCostToman',
            'accessoriesCostToman',
            'otherCostToman',
            'discountToman',
        ] as $key) {
            if (!is_finite((float) ($input[$key] ?? NAN)) || $input[$key] < 0) {
                $fields[$key] = 'مبلغ نمی‌تواند منفی باشد.';
            }
        }
        if ($fields !== []) {
            throw AppError::validation('اطلاعات سفارش معتبر نیست.', $fields);
        }
    }

    /** Number.isInteger */
    private static function isJsInt(mixed $n): bool
    {
        return (is_int($n) || (is_float($n) && is_finite($n))) && floor((float) $n) === (float) $n;
    }
}
