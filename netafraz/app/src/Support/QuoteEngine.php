<?php
/**
 * موتور محاسبه استعلام جعبه دوتکه — پورت دقیق src/shared/quote-engine.ts
 * orchestration: ابعاد → شیت‌بندی مقوا → شیت‌بندی روکش → قیمت‌گذاری → جمع‌ها/اخطارها
 */
declare(strict_types=1);

namespace HiradBox\Support;

final class QuoteEngine
{
    /**
     * قیمت پایهٔ کاغذ گلاسه و سلفون برای یک شیت؛ خروجی عمداً اعشاری می‌ماند
     * تا گردکردن در جمع سفارش انجام شود.
     * @return array{paperCostToman: float, cellophaneCostToman: float}
     */
    public static function calculateGlossyCoverSheetCosts(float $sheetWidthMm, float $sheetLengthMm, array $settings): array
    {
        $areaM2 = ($sheetWidthMm / 1000) * ($sheetLengthMm / 1000);
        $areaCm2 = ($sheetWidthMm / 10) * ($sheetLengthMm / 10);
        return [
            'paperCostToman' => $areaM2 * $settings['coverPaperGsm'] * $settings['coverPaperPricePerGramToman'],
            'cellophaneCostToman' => $areaCm2 * $settings['cellophanePricePerCm2Toman'],
        ];
    }

    public static function wastePercentForQuantity(int|float $quantity, array $tiers): float
    {
        $tier = Pricing::tierForQuantity((int) $quantity, $tiers);
        return $tier !== null ? (float) $tier['percent'] : 0.0;
    }

    private static function printRateForQuantity(int|float $quantity, array $tiers): ?array
    {
        return Pricing::tierForQuantity((int) $quantity, $tiers);
    }


    /**
     * مقادیر مؤثر محاسبه — پورت resolveEffectivePricing در quote-engine.ts:
     * overrideهای استعلام روی ثابت‌های فرمول، نرخ‌های مواد و تنظیمات قیمت‌گذاری سوار می‌شوند.
     *
     * @param array<string,mixed> $overrides
     * @param array<string,mixed> $materials
     * @param array<string,mixed> $settings
     * @return array{constants: array<string,mixed>, materials: array<string,mixed>, settings: array<string,mixed>}
     */
    public static function effectivePricing(array $overrides, array $constants, array $materials, array $settings): array
    {
        $baseBoard = self::pickDefined($materials['baseBoard'] ?? $materials['board'], $overrides['baseBoard'] ?? null);
        $lidBoard = self::pickDefined($materials['lidBoard'] ?? $materials['board'], $overrides['lidBoard'] ?? null);
        $cover = self::pickDefined($materials['cover'], $overrides['cover'] ?? null);
        $effSettings = $settings;
        foreach (['coverPaperGsm', 'coverPaperPricePerGramToman', 'cellophanePricePerCm2Toman', 'fourColorZincPricePerPlateToman', 'uvPricePerBoxToman', 'uvStencilCostToman'] as $key) {
            if (isset($overrides[$key])) {
                $effSettings[$key] = $overrides[$key];
            }
        }
        if (isset($overrides['fourColorPrintRatePerBoxToman'])) {
            $effSettings['fourColorPrintTiers'] = [
                ['minQuantity' => 1, 'ratePerBoxToman' => $overrides['fourColorPrintRatePerBoxToman']],
            ];
        }
        return [
            'constants' => [
                'boardTrimMm' => $overrides['boardTrimMm'] ?? $constants['boardTrimMm'],
                'lidClearanceMm' => $overrides['lidClearanceMm'] ?? $constants['lidClearanceMm'],
                'coverTurnInMm' => $overrides['coverTurnInMm'] ?? $constants['coverTurnInMm'],
            ],
            'materials' => ['board' => $baseBoard, 'baseBoard' => $baseBoard, 'lidBoard' => $lidBoard, 'cover' => $cover],
            'settings' => $effSettings,
        ];
    }

    /** @param array<string,mixed> $base */
    private static function pickDefined(array $base, mixed $over): array
    {
        if (!is_array($over)) {
            return $base;
        }
        foreach ($over as $key => $value) {
            if ($value !== null) {
                $base[$key] = $value;
            }
        }
        return $base;
    }

    /**
     * @param array<string,mixed> $input QuoteEngineInput
     * @param array{boardTrimMm:float,lidClearanceMm:float,coverTurnInMm:float} $constants
     * @param array<string,mixed> $materials QuoteEngineMaterials
     * @param array<string,mixed> $settings QuoteEnginePricingSettings
     * @return array<string,mixed> QuoteEngineResult
     */
    public static function computeQuote(array $input, array $constants, array $materials, array $settings): array
    {
        $errors = [];
        $warnings = [];
        $quantity = (int) $input['quantity'];
        $overrides = isset($input['pricingOverrides']) && is_array($input['pricingOverrides']) ? $input['pricingOverrides'] : [];
        $effective = self::effectivePricing($overrides, $constants, $materials, $settings);
        $constants = $effective['constants'];
        $materials = $effective['materials'];
        $settings = $effective['settings'];
        $wastePercent = isset($overrides['coverWastePercent'])
            ? (float) $overrides['coverWastePercent']
            : self::wastePercentForQuantity($quantity, $settings['coverWasteTiers']);
        $boardWastePercent = isset($overrides['boardWastePercent'])
            ? (float) $overrides['boardWastePercent']
            : self::wastePercentForQuantity($quantity, $settings['boardWasteTiers'] ?? $settings['coverWasteTiers']);

        $dimensions = Pricing::computeExpandedDimensions(
            [
                'widthMm' => $input['widthMm'],
                'lengthMm' => $input['lengthMm'],
                'baseHeightMm' => $input['baseHeightMm'],
                'lidHeightMm' => $input['lidHeightMm'],
            ],
            $constants,
        );

        $baseBoard = $materials['baseBoard'] ?? $materials['board'];
        $lidBoard = $materials['lidBoard'] ?? $materials['board'];
        $sameBoardRate = ($baseBoard['id'] ?? null) === ($lidBoard['id'] ?? null)
            && (float) ($baseBoard['sheetWidthMm'] ?? 0) === (float) ($lidBoard['sheetWidthMm'] ?? 0)
            && (float) ($baseBoard['sheetLengthMm'] ?? 0) === (float) ($lidBoard['sheetLengthMm'] ?? 0)
            && (float) ($baseBoard['pricePerKgToman'] ?? 0) === (float) ($lidBoard['pricePerKgToman'] ?? 0)
            && (float) ($baseBoard['sheetWeightKg'] ?? 0) === (float) ($lidBoard['sheetWeightKg'] ?? 0);
        if ($sameBoardRate) {
            $boardPlan = Pricing::planBoardCutting([
                'board' => $dimensions['board'],
                'sheetWidthMm' => $baseBoard['sheetWidthMm'],
                'sheetLengthMm' => $baseBoard['sheetLengthMm'],
                'quantity' => $quantity,
                'wastePercent' => $boardWastePercent,
                'allowRotation' => $settings['allowBoardRotation'] ?? true,
            ]);
            $baseSheetsNeeded = $boardPlan['chosen']['baseSheetsNeeded'] ?? $boardPlan['boardSheets'];
            $lidSheetsNeeded = $boardPlan['chosen']['lidSheetsNeeded'] ?? $boardPlan['boardSheets'];
        } else {
            $baseLayout = Pricing::layoutSinglePiece(
                ['w' => $dimensions['board']['baseWidthMm'], 'h' => $dimensions['board']['baseLengthMm']],
                (float) $baseBoard['sheetWidthMm'], (float) $baseBoard['sheetLengthMm'], 'base', $settings['allowBoardRotation'] ?? true,
            );
            $lidLayout = Pricing::layoutSinglePiece(
                ['w' => $dimensions['board']['lidWidthMm'], 'h' => $dimensions['board']['lidLengthMm']],
                (float) $lidBoard['sheetWidthMm'], (float) $lidBoard['sheetLengthMm'], 'lid', $settings['allowBoardRotation'] ?? true,
            );
            $setsWithWaste = (int) ceil($quantity * (1 + $boardWastePercent / 100));
            $baseSheetsNeeded = $baseLayout ? (int) ceil($setsWithWaste / $baseLayout['baseCount']) : 0;
            $lidSheetsNeeded = $lidLayout ? (int) ceil($setsWithWaste / $lidLayout['lidCount']) : 0;
            $boardSheets = $baseSheetsNeeded + $lidSheetsNeeded;
            $boardError = !$baseLayout || !$lidLayout
                ? 'قطعات مقوا روی ورق انتخابی کفی یا در جا نمی‌شوند. اندازه ورق یا ابعاد جعبه را بررسی کنید.'
                : null;
            $chosen = $boardError ? null : [
                'pattern' => 'separate-sheets', 'label' => 'ورق‌های جداگانه کفی و در',
                'basePerSheet' => $baseLayout['baseCount'], 'lidPerSheet' => $lidLayout['lidCount'],
                'setsPerSheet' => min($baseLayout['baseCount'], $lidLayout['lidCount']),
                'layouts' => [$baseLayout, $lidLayout],
                'sheetWidthMm' => $baseBoard['sheetWidthMm'], 'sheetLengthMm' => $baseBoard['sheetLengthMm'],
                'wastePercent' => max($baseLayout['wastePercent'], $lidLayout['wastePercent']),
                'sheetsNeeded' => $boardSheets, 'baseSheetsNeeded' => $baseSheetsNeeded, 'lidSheetsNeeded' => $lidSheetsNeeded,
            ];
            $boardPlan = [
                'chosen' => $chosen, 'alternatives' => [], 'setsWithWaste' => $setsWithWaste,
                'boardSheets' => $boardSheets, 'error' => $boardError,
            ];
        }

        $coverPlan = Pricing::planCoverCutting([
            'cover' => $dimensions['cover'],
            'sheetWidthMm' => $materials['cover']['sheetWidthMm'],
            'sheetLengthMm' => $materials['cover']['sheetLengthMm'],
            'quantity' => $quantity,
        ]);

        if (!empty($boardPlan['error'])) {
            $errors[] = $boardPlan['error'];
        }
        if (!empty($coverPlan['error'])) {
            $errors[] = $coverPlan['error'];
        }

        $boardSheets = $boardPlan['boardSheets'];
        $extraCoverSheets = max(0, (int) floor((float) $input['extraCoverSheets']));
        $coverSheets = !empty($coverPlan['error'])
            ? 0
            : $coverPlan['sheetsNeeded'] + $extraCoverSheets;

        $baseBoardPricePerSheetToman = Pricing::boardSheetPrice((float) $baseBoard['pricePerKgToman'], (float) $baseBoard['sheetWeightKg']);
        $lidBoardPricePerSheetToman = Pricing::boardSheetPrice((float) $lidBoard['pricePerKgToman'], (float) $lidBoard['sheetWeightKg']);
        $boardCostToman = $sameBoardRate
            ? Pricing::jsRound($baseBoardPricePerSheetToman * $boardSheets)
            : Pricing::jsRound($baseBoardPricePerSheetToman * $baseSheetsNeeded + $lidBoardPricePerSheetToman * $lidSheetsNeeded);
        $coverSheetBaseCosts = $materials['cover']['kind'] === 'glossy'
            ? self::calculateGlossyCoverSheetCosts(
                (float) $materials['cover']['sheetWidthMm'],
                (float) $materials['cover']['sheetLengthMm'],
                $settings,
            )
            : ['paperCostToman' => (float) $materials['cover']['pricePerSheetToman'], 'cellophaneCostToman' => 0.0];
        $coverPaperCostToman = Pricing::jsRound($coverSheetBaseCosts['paperCostToman'] * $coverSheets);
        $cellophaneCostToman = Pricing::jsRound($coverSheetBaseCosts['cellophaneCostToman'] * $coverSheets);
        $coverWasteCostToman = Pricing::jsRound(
            ($coverSheetBaseCosts['paperCostToman'] + $coverSheetBaseCosts['cellophaneCostToman'])
                * $coverSheets
                * ($wastePercent / 100),
        );

        $fourColorPrintCostToman = 0.0;
        $fourColorZincCostToman = 0.0;
        if (!empty($input['fourColorPrintEnabled'])) {
            $tier = self::printRateForQuantity($quantity, $settings['fourColorPrintTiers']);
            if ($tier === null || $tier['ratePerBoxToman'] <= 0) {
                $errors[] = 'نرخ چاپ چهاررنگ برای این تیراژ در تنظیمات ثبت نشده است.';
            } else {
                $fourColorPrintCostToman = Pricing::jsRound($tier['ratePerBoxToman'] * $quantity);
            }
            if ($settings['fourColorZincPricePerPlateToman'] <= 0) {
                $errors[] = 'نرخ هر زینک چاپ چهاررنگ باید در تنظیمات بیشتر از صفر باشد.';
            } else {
                $fourColorZincCostToman = Pricing::jsRound($settings['fourColorZincPricePerPlateToman'] * 4);
            }
        }

        $uvProductionCostToman = 0.0;
        $uvStencilCostToman = 0.0;
        $uvFilmCostToman = 0.0;
        if (!empty($input['uvEnabled'])) {
            if ($quantity < $settings['uvMinimumQuantity']) {
                $errors[] = 'حداقل تیراژ چاپ UV برابر ' . self::numText($settings['uvMinimumQuantity']) . ' عدد است.';
            }
            if ($settings['uvPricePerBoxToman'] <= 0) {
                $errors[] = 'نرخ چاپ UV به‌ازای هر جعبه باید در تنظیمات بیشتر از صفر باشد.';
            } else {
                $uvProductionCostToman = Pricing::jsRound($settings['uvPricePerBoxToman'] * $quantity);
            }
            $uvStencilCostToman = Pricing::jsRound($settings['uvStencilCostToman']);
            $uvFilmCostToman = Pricing::jsRound((float) $input['uvFilmCostToman']);
        }

        $moldCostToman = Pricing::jsRound((float) ($overrides['moldCostToman'] ?? $baseBoard['moldCostToman'] ?? 0));

        $pricing = Pricing::computePricing([
            'boardPricePerSheetToman' => $baseBoardPricePerSheetToman,
            'boardSheets' => $boardSheets,
            'boardCostToman' => $boardCostToman,
            'coverPricePerSheetToman' => $materials['cover']['pricePerSheetToman'],
            'coverSheets' => $coverSheets,
            'coverPaperCostToman' => $coverPaperCostToman,
            'cellophaneCostToman' => $cellophaneCostToman,
            'coverWasteCostToman' => $coverWasteCostToman,
            'servicesCostToman' => $input['servicesCostToman'],
            'printCostToman' => $input['printCostToman'],
            'fourColorPrintCostToman' => $fourColorPrintCostToman,
            'fourColorZincCostToman' => $fourColorZincCostToman,
            'uvProductionCostToman' => $uvProductionCostToman,
            'uvStencilCostToman' => $uvStencilCostToman,
            'uvFilmCostToman' => $uvFilmCostToman,
            'moldCostToman' => $moldCostToman,
            'accessoriesCostToman' => $input['accessoriesCostToman'],
            'otherCostToman' => $input['otherCostToman'],
            'discountToman' => $input['discountToman'],
            'profitPercent' => $input['profitPercent'],
            'taxEnabled' => (bool) $input['taxEnabled'],
            'taxPercent' => $input['taxPercent'],
        ]);

        $chosen = $boardPlan['chosen'] ?? null;
        if ($chosen !== null && $chosen['basePerSheet'] !== $chosen['lidPerSheet']) {
            $warnings[] = 'در چیدمان مقوا تعداد کفی و درب در هر ورق برابر نیست؛ ورق‌های اضافی برای جبران اختلاف در نظر گرفته شده است.';
        }
        if ($quantity > 0 && ($coverPlan['pattern'] ?? null) === 'combined' && (int) $coverPlan['setsPerSheet'] > 1) {
            $setsPerSheet = (int) $coverPlan['setsPerSheet'];
            $mod = $quantity % $setsPerSheet;
            $wastedCapacity = $setsPerSheet - ($mod !== 0 ? $mod : $setsPerSheet);
            if ($wastedCapacity > 0 && $wastedCapacity < $setsPerSheet - 1) {
                $warnings[] = 'تیراژ مضرب بازده شیت روکش نیست؛ ظرفیت باقی‌مانده آخرین شیت استفاده نمی‌شود.';
            }
        }

        $finalTotalToman = count($errors) > 0 ? 0 : $pricing['finalTotalToman'];

        return [
            'ok' => count($errors) === 0,
            'errors' => $errors,
            'dimensions' => $dimensions,
            'boardPlan' => $boardPlan,
            'coverPlan' => $coverPlan,
            'quantities' => [
                'quantity' => $quantity,
                'wastePercent' => $wastePercent,
                'boardWastePercent' => $boardWastePercent,
                'piecesWithWaste' => $boardPlan['setsWithWaste'],
                'boardSheets' => $boardSheets,
                'coverSheets' => $coverSheets,
                'extraCoverSheets' => $extraCoverSheets,
                'coverPieces' => $quantity * 2,
            ],
            'pricing' => $pricing,
            'totals' => [
                'finalTotalToman' => $finalTotalToman,
                'finalTotalRial' => Pricing::toRial($finalTotalToman),
                'unitPriceToman' => $quantity > 0 ? Pricing::jsRound($finalTotalToman / $quantity) : 0,
                'unitPriceRial' => $quantity > 0 ? Pricing::toRial(Pricing::jsRound($finalTotalToman / $quantity)) : 0,
            ],
            'chosenBoardPlan' => $chosen,
            'warnings' => $warnings,
        ];
    }

    /** قالب عدد برای پیام اخطار مثل `${settings.uvMinimumQuantity}` در JS */
    private static function numText(float|int $n): string
    {
        return floor((float) $n) === (float) $n ? (string) (int) $n : (string) $n;
    }
}
