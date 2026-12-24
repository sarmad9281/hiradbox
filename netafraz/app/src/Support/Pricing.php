<?php
/**
 * هستهٔ محاسبات — پورت وفادار src/shared/pricing.ts
 * (هندسه جعبه دوتکه، شیت‌بندی shelf با DP، قیمت‌گذاری)
 *
 * قواعد برابری با JavaScript:
 *  - jsRound(x)  ≡ Math.round(x)   (half toward +∞ = floor(x+0.5))
 *  - ceilSafe(x) ≡ Math.ceil(x - 1e-9)
 *  - floor/trunc ≡ (int) برای مقدارهای مثبت دامنه
 *  - همهٔ عملیات با ترتیب دقیق منبع تا بایت‌به‌بایت یکسان بماند.
 */
declare(strict_types=1);

namespace HiradBox\Support;

final class Pricing
{
    public const DEFAULT_FORMULA_CONSTANTS = [
        'boardTrimMm' => 15,
        'lidClearanceMm' => 5,
        'coverTurnInMm' => 31,
    ];

    private const EPS = 1e-6;
    private const MAX_STATES_PER_HEIGHT = 60;

    /** معادل Math.round — نیم‌به‌بالا (همان نیم‌به‌بالای JS) */
    public static function jsRound(float $x): int
    {
        return (int) floor($x + 0.5);
    }

    /** معادل Math.round روی اعداد اعشاری (برای خروجی float مثل round2) */
    public static function jsRoundF(float $x): float
    {
        return (float) (int) floor($x + 0.5);
    }

    /** معادل ceilSafe: Math.ceil(value - 1e-9) */
    public static function ceilSafe(float $value): int
    {
        return (int) ceil($value - 1e-9);
    }

    public static function round2(float $value): float
    {
        return self::jsRoundF($value * 100) / 100;
    }

    /** معادل Math.trunc برای مقدارهای دامنهٔ ما */
    public static function trunc(float $x): int
    {
        return (int) $x;
    }

    /**
     * انتخاب آخرین بازه‌ای که حداقل تیراژ آن از تیراژ سفارش بیشتر نیست.
     * @param list<array{minQuantity:int}> $tiers
     * @return array{minQuantity:int}|null
     */
    public static function tierForQuantity(int $quantity, array $tiers): ?array
    {
        $selected = null;
        foreach ($tiers as $tier) {
            if ($tier['minQuantity'] <= $quantity
                && ($selected === null || $tier['minQuantity'] > $selected['minQuantity'])) {
                $selected = $tier;
            }
        }
        return $selected;
    }

    /**
     * ابعاد گستردهٔ مقوا و روکش — معادل computeExpandedDimensions
     * @param array{widthMm:float,lengthMm:float,baseHeightMm:float,lidHeightMm:float} $input
     * @param array{boardTrimMm:float,lidClearanceMm:float,coverTurnInMm:float} $constants
     * @return array{board:array<string,float>,cover:array<string,float>}
     */
    public static function computeExpandedDimensions(array $input, array $constants): array
    {
        $W = $input['widthMm'];
        $L = $input['lengthMm'];
        $Hbase = $input['baseHeightMm'];
        $Hlid = $input['lidHeightMm'];
        $boardTrimMm = $constants['boardTrimMm'];
        $lidClearanceMm = $constants['lidClearanceMm'];
        $coverTurnInMm = $constants['coverTurnInMm'];

        return [
            'board' => [
                'baseWidthMm' => (float) self::jsRound($W + 2 * $Hbase + $boardTrimMm),
                'baseLengthMm' => (float) self::jsRound($L + 2 * $Hbase + $boardTrimMm),
                'lidWidthMm' => (float) self::jsRound($W + $lidClearanceMm + 2 * $Hlid + $boardTrimMm),
                'lidLengthMm' => (float) self::jsRound($L + $lidClearanceMm + 2 * $Hlid + $boardTrimMm),
            ],
            'cover' => [
                'baseWidthMm' => (float) self::jsRound($W + 2 * $Hbase + $coverTurnInMm),
                'baseLengthMm' => (float) self::jsRound($L + 2 * $Hbase + $coverTurnInMm),
                'lidWidthMm' => (float) self::jsRound($W + $lidClearanceMm + 2 * $Hlid + $coverTurnInMm),
                'lidLengthMm' => (float) self::jsRound($L + $lidClearanceMm + 2 * $Hlid + $coverTurnInMm),
            ],
        ];
    }

    /* ---------------------------- چیدمان روی ورق ---------------------------- */

    /** @param array{w:float,h:float} $piece @param array{w:float,h:float} $sheet */
    private static function generateRowPatterns(array $base, array $lid, float $sheetWidthMm, bool $allowRotation = true): array
    {
        $patterns = [];
        $seen = [];

        $baseOrientations = [['w' => $base['w'], 'h' => $base['h'], 'rotated' => false]];
        $lidOrientations = [['w' => $lid['w'], 'h' => $lid['h'], 'rotated' => false]];
        if ($allowRotation) {
            $baseOrientations[] = ['w' => $base['h'], 'h' => $base['w'], 'rotated' => true];
            $lidOrientations[] = ['w' => $lid['h'], 'h' => $lid['w'], 'rotated' => true];
        }

        foreach ($baseOrientations as $bo) {
            foreach ($lidOrientations as $lo) {
                if ($bo['w'] > $sheetWidthMm + self::EPS || $lo['w'] > $sheetWidthMm + self::EPS) {
                    continue;
                }
                // ورودی معتبر همیشه ابعاد مثبت عددی است؛ نامعتبر → همان مسیر «جا نمی‌شود»
                if (!is_numeric($bo['w']) || !is_numeric($lo['w']) || $bo['w'] <= 0 || $lo['w'] <= 0) {
                    continue;
                }
                $maxBase = (int) floor(($sheetWidthMm + self::EPS) / $bo['w']);
                $maxLid = (int) floor(($sheetWidthMm + self::EPS) / $lo['w']);
                for ($nb = 0; $nb <= $maxBase; $nb++) {
                    for ($nl = 0; $nl <= $maxLid; $nl++) {
                        if ($nb === 0 && $nl === 0) {
                            continue;
                        }
                        foreach ([true, false] as $baseFirst) {
                            $width = $nb * $bo['w'] + $nl * $lo['w'];
                            if ($width > $sheetWidthMm + self::EPS) {
                                continue;
                            }
                            $key = self::numKey($bo['w']) . 'x' . self::numKey($bo['h'])
                                . '#' . self::numKey($lo['w']) . 'x' . self::numKey($lo['h'])
                                . '#' . $nb . '#' . $nl . '#' . ($baseFirst ? '1' : '0');
                            if (isset($seen[$key])) {
                                continue;
                            }
                            $seen[$key] = true;

                            $pieces = [];
                            $x = 0.0;
                            for ($i = 0; $i < $nb; $i++) {
                                $pieces[] = ['x' => $x, 'w' => $bo['w'], 'h' => $bo['h'], 'kind' => 'base', 'rotated' => $bo['rotated']];
                                $x += $bo['w'];
                            }
                            for ($i = 0; $i < $nl; $i++) {
                                $pieces[] = ['x' => $x, 'w' => $lo['w'], 'h' => $lo['h'], 'kind' => 'lid', 'rotated' => $lo['rotated']];
                                $x += $lo['w'];
                            }
                            // ترتیب push: در حالت baseFirst اول کفی‌ها سپس درب‌ها؛ در حالت false برعکس
                            if (!$baseFirst) {
                                // بازچینش همان ترتیب منبع: اول lidها بعد baseها
                                $lidParts = [];
                                $baseParts = [];
                                foreach ($pieces as $p) {
                                    if ($p['kind'] === 'base') {
                                        $baseParts[] = $p;
                                    } else {
                                        $lidParts[] = $p;
                                    }
                                }
                                $pieces = array_merge($lidParts, $baseParts);
                            }

                            $height = max($nb > 0 ? $bo['h'] : 0.0, $nl > 0 ? $lo['h'] : 0.0);
                            $patterns[] = [
                                'width' => $width,
                                'height' => $height,
                                'baseCount' => $nb,
                                'lidCount' => $nl,
                                'pieces' => $pieces,
                            ];
                        }
                    }
                }
            }
        }
        return $patterns;
    }

    /** تبدیل عدد به رشتهٔ کلید با همان نمایش JS برای اعداد دامنهٔ ما */
    private static function numKey(float $v): string
    {
        if ($v === (float) (int) $v && abs($v) < 1e15) {
            return (string) (int) $v;
        }
        // نمایش اعشاری کوتاه مثل JS (precision پیش‌فرض)
        $s = rtrim(rtrim(sprintf('%.10F', $v), '0'), '.');
        return $s === '' || $s === '-' ? '0' : $s;
    }

    private static function scoreState(array $state): int
    {
        return min($state['base'], $state['lid']) * 1000 + $state['base'] + $state['lid'];
    }

    /**
     * بهترین چیدمان روی یک ورق — معادل packSheet (DP روی ارتفاع با حالت‌های غیرمغلوب)
     * @return array<string,mixed>|null
     */
    public static function packSheet(array $base, array $lid, float $sheetWidthMm, float $sheetLengthMm, bool $allowRotation = true): ?array
    {
        $all = self::generateRowPatterns($base, $lid, $sheetWidthMm, $allowRotation);
        $patterns = array_values(array_filter(
            $all,
            static fn (array $p): bool => $p['height'] <= $sheetLengthMm + self::EPS,
        ));
        if ($patterns === []) {
            return null;
        }

        $maxY = (int) floor($sheetLengthMm + self::EPS);
        /** @var list<list<array{base:int,lid:int,rows:list<int>}>> $buckets */
        $buckets = array_fill(0, $maxY + 1, []);
        $buckets[0][] = ['base' => 0, 'lid' => 0, 'rows' => []];

        $patternCount = count($patterns);
        for ($y = 0; $y <= $maxY; $y++) {
            $bucket = $buckets[$y];
            $bucketLen = count($bucket);
            for ($si = 0; $si < $bucketLen; $si++) {
                $state = $bucket[$si];
                for ($pi = 0; $pi < $patternCount; $pi++) {
                    $pattern = $patterns[$pi];
                    $newY = $y + $pattern['height'];
                    if ($newY > $maxY + self::EPS) {
                        continue;
                    }
                    $target = $buckets[(int) $newY];
                    $candidate = [
                        'base' => $state['base'] + $pattern['baseCount'],
                        'lid' => $state['lid'] + $pattern['lidCount'],
                        'rows' => array_merge($state['rows'], [$pi]),
                    ];
                    $dominated = false;
                    foreach ($target as $existing) {
                        if ($existing['base'] >= $candidate['base'] && $existing['lid'] >= $candidate['lid']) {
                            $dominated = true;
                            break;
                        }
                    }
                    if ($dominated) {
                        continue;
                    }
                    for ($i = count($target) - 1; $i >= 0; $i--) {
                        $existing = $target[$i];
                        if ($candidate['base'] >= $existing['base'] && $candidate['lid'] >= $existing['lid']) {
                            array_splice($target, $i, 1);
                        }
                    }
                    $target[] = $candidate;
                    if (count($target) > self::MAX_STATES_PER_HEIGHT) {
                        usort($target, static fn (array $a, array $b): int => self::scoreState($b) - self::scoreState($a));
                        $target = array_slice($target, 0, self::MAX_STATES_PER_HEIGHT);
                    }
                    $buckets[(int) $newY] = $target;
                }
            }
        }

        $best = null;
        $bestSets = 0;
        $bestPieces = 0;
        for ($y = 0; $y <= $maxY; $y++) {
            foreach ($buckets[$y] as $state) {
                $sets = min($state['base'], $state['lid']);
                $pieces = $state['base'] + $state['lid'];
                if ($sets > $bestSets || ($sets === $bestSets && $pieces > $bestPieces)) {
                    $best = $state;
                    $bestSets = $sets;
                    $bestPieces = $pieces;
                }
            }
        }

        if ($best === null || $best['rows'] === []) {
            return null;
        }

        $rows = [];
        $cursorY = 0;
        foreach ($best['rows'] as $pi) {
            $pattern = $patterns[$pi];
            $rowPieces = [];
            foreach ($pattern['pieces'] as $p) {
                $rowPieces[] = [
                    'x' => $p['x'],
                    'y' => (float) $cursorY,
                    'w' => $p['w'],
                    'h' => $p['h'],
                    'rotated' => $p['rotated'],
                    'kind' => $p['kind'],
                ];
            }
            $rows[] = ['y' => (float) $cursorY, 'height' => $pattern['height'], 'pieces' => $rowPieces];
            $cursorY += $pattern['height'];
        }

        $usedArea = 0.0;
        foreach ($rows as $row) {
            foreach ($row['pieces'] as $p) {
                $usedArea += $p['w'] * $p['h'];
            }
        }
        $sheetArea = $sheetWidthMm * $sheetLengthMm;

        return [
            'sheetWidthMm' => $sheetWidthMm,
            'sheetLengthMm' => $sheetLengthMm,
            'rows' => $rows,
            'baseCount' => $best['base'],
            'lidCount' => $best['lid'],
            'setsPerSheet' => $bestSets,
            'usedAreaMm2' => $usedArea,
            'sheetAreaMm2' => $sheetArea,
            'wastePercent' => self::percentWaste($usedArea, $sheetArea),
        ];
    }

    private static function percentWaste(float $used, float $total): float
    {
        if ($total <= 0) {
            return 100.0;
        }
        return self::round2((($total - $used) / $total) * 100);
    }

    /** چیدمان شبکه‌ای یک نوع قطعه — معادل layoutSinglePiece */
    public static function layoutSinglePiece(array $piece, float $sheetWidthMm, float $sheetLengthMm, string $kind = 'base', bool $allowRotation = true): ?array
    {
        $variants = [['w' => $piece['w'], 'h' => $piece['h'], 'rotated' => false]];
        if ($allowRotation) {
            $variants[] = ['w' => $piece['h'], 'h' => $piece['w'], 'rotated' => true];
        }
        $best = null;
        foreach ($variants as $v) {
            if ($v['w'] > $sheetWidthMm + self::EPS || $v['h'] > $sheetLengthMm + self::EPS) {
                continue;
            }
            if (!is_numeric($v['w']) || !is_numeric($v['h']) || $v['w'] <= 0 || $v['h'] <= 0) {
                continue;
            }
            $cols = (int) floor(($sheetWidthMm + self::EPS) / $v['w']);
            $rows = (int) floor(($sheetLengthMm + self::EPS) / $v['h']);
            if ($cols <= 0 || $rows <= 0) {
                continue;
            }
            if ($best === null || $cols * $rows > $best['cols'] * $best['rows']) {
                $best = ['v' => $v, 'cols' => $cols, 'rows' => $rows];
            }
        }
        if ($best === null) {
            return null;
        }
        $v = $best['v'];
        $cols = $best['cols'];
        $rowsN = $best['rows'];
        $layoutRows = [];
        for ($r = 0; $r < $rowsN; $r++) {
            $pieces = [];
            for ($c = 0; $c < $cols; $c++) {
                $pieces[] = [
                    'x' => (float) ($c * $v['w']),
                    'y' => (float) ($r * $v['h']),
                    'w' => $v['w'],
                    'h' => $v['h'],
                    'rotated' => $v['rotated'],
                    'kind' => $kind,
                ];
            }
            $layoutRows[] = ['y' => (float) ($r * $v['h']), 'height' => $v['h'], 'pieces' => $pieces];
        }
        $count = $cols * $rowsN;
        $usedArea = $count * $v['w'] * $v['h'];
        $sheetArea = $sheetWidthMm * $sheetLengthMm;
        return [
            'sheetWidthMm' => $sheetWidthMm,
            'sheetLengthMm' => $sheetLengthMm,
            'rows' => $layoutRows,
            'baseCount' => $kind === 'base' ? $count : 0,
            'lidCount' => $kind === 'lid' ? $count : 0,
            'setsPerSheet' => 0,
            'usedAreaMm2' => $usedArea,
            'sheetAreaMm2' => $sheetArea,
            'wastePercent' => self::percentWaste($usedArea, $sheetArea),
        ];
    }

    /** تعداد ورق موردنیاز یک راهبرد — معادل sheetsForSets */
    public static function sheetsForSets(array $plan, int $sets): int
    {
        if ($plan['pattern'] === 'combined') {
            return $plan['setsPerSheet'] > 0 ? self::ceilSafe($sets / $plan['setsPerSheet']) : 0;
        }
        $base = $plan['basePerSheet'] > 0 ? self::ceilSafe($sets / $plan['basePerSheet']) : 0;
        $lid = $plan['lidPerSheet'] > 0 ? self::ceilSafe($sets / $plan['lidPerSheet']) : 0;
        return $base + $lid;
    }

    /** تعداد شیت روکش موردنیاز — معادل coverSheetsForSets */
    public static function coverSheetsForSets(array $plan, int $sets): int
    {
        if ($plan['pattern'] === 'separate-sheets') {
            if ($plan['basePerSheet'] <= 0 || $plan['lidPerSheet'] <= 0) {
                return 0;
            }
            return self::ceilSafe($sets / $plan['basePerSheet']) + self::ceilSafe($sets / $plan['lidPerSheet']);
        }
        return $plan['setsPerSheet'] > 0 ? self::ceilSafe($sets / $plan['setsPerSheet']) : 0;
    }

    /**
     * چیدمان روکش — معادل planCoverCutting
     * @param array{cover:array<string,float>,sheetWidthMm:float,sheetLengthMm:float,quantity?:int} $input
     * @return array<string,mixed>
     */
    public static function planCoverCutting(array $input): array
    {
        $cover = $input['cover'];
        $sheetWidthMm = $input['sheetWidthMm'];
        $sheetLengthMm = $input['sheetLengthMm'];
        $quantity = max(0, self::trunc((float) ($input['quantity'] ?? 0)));
        $base = ['w' => $cover['baseWidthMm'], 'h' => $cover['baseLengthMm']];
        $lid = ['w' => $cover['lidWidthMm'], 'h' => $cover['lidLengthMm']];

        $layout = self::packSheet($base, $lid, $sheetWidthMm, $sheetLengthMm);

        if ($layout === null || $layout['baseCount'] < 1 || $layout['lidCount'] < 1) {
            $baseLayout = self::layoutSinglePiece($base, $sheetWidthMm, $sheetLengthMm, 'base');
            $lidLayout = self::layoutSinglePiece($lid, $sheetWidthMm, $sheetLengthMm, 'lid');
            $baseOnly = $baseLayout['baseCount'] ?? 0;
            $lidOnly = $lidLayout['lidCount'] ?? 0;
            if ($baseOnly > 0 && $lidOnly > 0 && $baseLayout !== null && $lidLayout !== null) {
                $baseSheetsNeeded = $quantity > 0 ? self::ceilSafe($quantity / $baseOnly) : 0;
                $lidSheetsNeeded = $quantity > 0 ? self::ceilSafe($quantity / $lidOnly) : 0;
                $totalUsedArea = $baseLayout['usedAreaMm2'] + $lidLayout['usedAreaMm2'];
                return [
                    'sheetWidthMm' => $sheetWidthMm,
                    'sheetLengthMm' => $sheetLengthMm,
                    'pattern' => 'separate-sheets',
                    'setsPerSheet' => min($baseOnly, $lidOnly),
                    'basePerSheet' => $baseOnly,
                    'lidPerSheet' => $lidOnly,
                    'layout' => $baseLayout,
                    'layouts' => [$baseLayout, $lidLayout],
                    'wastePercent' => self::percentWaste($totalUsedArea, 2 * $sheetWidthMm * $sheetLengthMm),
                    'sheetsNeeded' => $baseSheetsNeeded + $lidSheetsNeeded,
                    'baseSheetsNeeded' => $baseSheetsNeeded,
                    'lidSheetsNeeded' => $lidSheetsNeeded,
                    'error' => null,
                ];
            }
            return [
                'sheetWidthMm' => $sheetWidthMm,
                'sheetLengthMm' => $sheetLengthMm,
                'pattern' => 'combined',
                'setsPerSheet' => 0,
                'basePerSheet' => $baseOnly,
                'lidPerSheet' => $lidOnly,
                'layout' => $layout,
                'layouts' => $layout !== null ? [$layout] : [],
                'wastePercent' => 100.0,
                'sheetsNeeded' => 0,
                'baseSheetsNeeded' => null,
                'lidSheetsNeeded' => null,
                'error' => 'روکش کفی یا درب روی شیت انتخابی جا نمی‌شود. اندازه شیت روکش یا ابعاد جعبه را بررسی کنید.',
            ];
        }

        $setsPerSheet = min($layout['baseCount'], $layout['lidCount']);
        return [
            'sheetWidthMm' => $sheetWidthMm,
            'sheetLengthMm' => $sheetLengthMm,
            'pattern' => 'combined',
            'setsPerSheet' => $setsPerSheet,
            'basePerSheet' => $layout['baseCount'],
            'lidPerSheet' => $layout['lidCount'],
            'layout' => $layout,
            'layouts' => [$layout],
            'wastePercent' => $layout['wastePercent'],
            'sheetsNeeded' => $quantity > 0 ? self::ceilSafe($quantity / $setsPerSheet) : 0,
            'baseSheetsNeeded' => null,
            'lidSheetsNeeded' => null,
            'error' => null,
        ];
    }

    /**
     * بهترین راهبرد شیت‌بندی مقوا — معادل planBoardCutting
     * @param array{board:array<string,float>,sheetWidthMm:float,sheetLengthMm:float,quantity:int,wastePercent:float} $input
     * @return array<string,mixed>
     */
    public static function planBoardCutting(array $input): array
    {
        $board = $input['board'];
        $sheetWidthMm = $input['sheetWidthMm'];
        $sheetLengthMm = $input['sheetLengthMm'];
        $quantity = (int) $input['quantity'];
        $wastePercent = $input['wastePercent'];
        $base = ['w' => $board['baseWidthMm'], 'h' => $board['baseLengthMm']];
        $lid = ['w' => $board['lidWidthMm'], 'h' => $board['lidLengthMm']];

        $setsWithWaste = self::ceilSafe($quantity * (1 + max(0.0, $wastePercent) / 100));

        $allowRotation = $input['allowRotation'] ?? true;
        $combinedLayout = self::packSheet($base, $lid, $sheetWidthMm, $sheetLengthMm, $allowRotation);
        $baseOnlyLayout = self::layoutSinglePiece($base, $sheetWidthMm, $sheetLengthMm, 'base', $allowRotation);
        $lidOnlyLayout = self::layoutSinglePiece($lid, $sheetWidthMm, $sheetLengthMm, 'lid', $allowRotation);

        $alternatives = [];

        if ($combinedLayout !== null && $combinedLayout['baseCount'] > 0 && $combinedLayout['lidCount'] > 0) {
            $setsPerSheet = min($combinedLayout['baseCount'], $combinedLayout['lidCount']);
            $alternatives[] = [
                'pattern' => 'combined',
                'label' => 'ورق ترکیبی (کفی و درب روی یک ورق)',
                'basePerSheet' => $combinedLayout['baseCount'],
                'lidPerSheet' => $combinedLayout['lidCount'],
                'setsPerSheet' => $setsPerSheet,
                'layouts' => [$combinedLayout],
                'sheetWidthMm' => $sheetWidthMm,
                'sheetLengthMm' => $sheetLengthMm,
                'wastePercent' => $combinedLayout['wastePercent'],
                'sheetsNeeded' => $setsWithWaste > 0 ? self::ceilSafe($setsWithWaste / $setsPerSheet) : 0,
                'baseSheetsNeeded' => null,
                'lidSheetsNeeded' => null,
            ];
        }

        $basePerSheet = $baseOnlyLayout['baseCount'] ?? 0;
        $lidPerSheet = $lidOnlyLayout['lidCount'] ?? 0;
        if ($basePerSheet > 0 && $lidPerSheet > 0 && $baseOnlyLayout !== null && $lidOnlyLayout !== null) {
            $layouts = [$baseOnlyLayout, $lidOnlyLayout];
            $totalUsed = $baseOnlyLayout['usedAreaMm2'] + $lidOnlyLayout['usedAreaMm2'];
            $baseSheetsNeeded = self::ceilSafe($setsWithWaste / $basePerSheet);
            $lidSheetsNeeded = self::ceilSafe($setsWithWaste / $lidPerSheet);
            $alternatives[] = [
                'pattern' => 'separate-sheets',
                'label' => 'ورق‌های جداگانه (یک ورق کفی، یک ورق درب)',
                'basePerSheet' => $basePerSheet,
                'lidPerSheet' => $lidPerSheet,
                'setsPerSheet' => min($basePerSheet, $lidPerSheet),
                'layouts' => $layouts,
                'sheetWidthMm' => $sheetWidthMm,
                'sheetLengthMm' => $sheetLengthMm,
                'wastePercent' => self::percentWaste($totalUsed, 2 * $sheetWidthMm * $sheetLengthMm),
                'sheetsNeeded' => $baseSheetsNeeded + $lidSheetsNeeded,
                'baseSheetsNeeded' => $baseSheetsNeeded,
                'lidSheetsNeeded' => $lidSheetsNeeded,
            ];
        }

        if ($alternatives === []) {
            return [
                'chosen' => null,
                'alternatives' => [],
                'setsWithWaste' => $setsWithWaste,
                'boardSheets' => 0,
                'error' => 'قطعات مقوا روی ورق انتخابی جا نمی‌شوند. اندازه ورق یا ابعاد جعبه را بررسی کنید.',
            ];
        }

        usort($alternatives, static function (array $a, array $b): int {
            $diff = $a['sheetsNeeded'] - $b['sheetsNeeded'];
            if ($diff !== 0) {
                return $diff;
            }
            if ($b['setsPerSheet'] !== $a['setsPerSheet']) {
                return $b['setsPerSheet'] - $a['setsPerSheet'];
            }
            // a.wastePercent - b.wastePercent با دقت float
            return $a['wastePercent'] <=> $b['wastePercent'];
        });

        $chosen = $alternatives[0];
        return [
            'chosen' => $chosen,
            'alternatives' => $alternatives,
            'setsWithWaste' => $setsWithWaste,
            'boardSheets' => $chosen['sheetsNeeded'],
            'error' => null,
        ];
    }

    /**
     * قیمت‌گذاری — معادل computePricing با همان ترتیب قطعی
     * @param array<string,mixed> $input
     * @return array<string,int|float>
     */
    public static function computePricing(array $input): array
    {
        $boardCostToman = self::jsRound($input['boardCostToman'] ?? ($input['boardPricePerSheetToman'] * $input['boardSheets']));
        // در منبع: !== undefined یعنی کلید وجود دارد (null هم !== undefined است)
        $hasDetailedCoverCosts = array_key_exists('coverPaperCostToman', $input)
            || array_key_exists('cellophaneCostToman', $input)
            || array_key_exists('coverWasteCostToman', $input);
        $legacyCoverCostToman = self::jsRound($input['coverPricePerSheetToman'] * $input['coverSheets']);
        $coverPaperCostToman = self::jsRound(
            $input['coverPaperCostToman'] ?? ($hasDetailedCoverCosts ? 0 : $legacyCoverCostToman),
        );
        $cellophaneCostToman = self::jsRound($input['cellophaneCostToman'] ?? 0);
        $coverWasteCostToman = self::jsRound($input['coverWasteCostToman'] ?? 0);
        $coverCostToman = $hasDetailedCoverCosts
            ? $coverPaperCostToman + $cellophaneCostToman + $coverWasteCostToman
            : $legacyCoverCostToman;
        $materialsCostToman = $boardCostToman + $coverCostToman;

        $manualPrintCostToman = self::jsRound($input['printCostToman']);
        $fourColorPrintCostToman = self::jsRound($input['fourColorPrintCostToman'] ?? 0);
        $fourColorZincCostToman = self::jsRound($input['fourColorZincCostToman'] ?? 0);
        $uvProductionCostToman = self::jsRound($input['uvProductionCostToman'] ?? 0);
        $uvStencilCostToman = self::jsRound($input['uvStencilCostToman'] ?? 0);
        $uvFilmCostToman = self::jsRound($input['uvFilmCostToman'] ?? 0);
        $moldCostToman = self::jsRound($input['moldCostToman'] ?? 0);
        $printCostToman = $manualPrintCostToman + $fourColorPrintCostToman + $fourColorZincCostToman
            + $uvProductionCostToman + $uvStencilCostToman + $uvFilmCostToman;

        $baseCostToman = $materialsCostToman + $input['servicesCostToman'] + $printCostToman
            + $moldCostToman + $input['accessoriesCostToman'] + $input['otherCostToman'];

        $profitToman = self::jsRound(($baseCostToman * $input['profitPercent']) / 100);
        $subtotalToman = $baseCostToman + $profitToman;
        $discountToman = min(max(0, self::jsRound($input['discountToman'])), $subtotalToman);
        $afterDiscountToman = $subtotalToman - $discountToman;
        $taxToman = $input['taxEnabled']
            ? self::jsRound(($afterDiscountToman * max(0.0, (float) $input['taxPercent'])) / 100)
            : 0;

        return [
            'boardCostToman' => $boardCostToman,
            'coverPaperCostToman' => $coverPaperCostToman,
            'cellophaneCostToman' => $cellophaneCostToman,
            'coverWasteCostToman' => $coverWasteCostToman,
            'coverCostToman' => $coverCostToman,
            'materialsCostToman' => $materialsCostToman,
            'servicesCostToman' => $input['servicesCostToman'],
            'manualPrintCostToman' => $manualPrintCostToman,
            'fourColorPrintCostToman' => $fourColorPrintCostToman,
            'fourColorZincCostToman' => $fourColorZincCostToman,
            'uvProductionCostToman' => $uvProductionCostToman,
            'uvStencilCostToman' => $uvStencilCostToman,
            'uvFilmCostToman' => $uvFilmCostToman,
            'moldCostToman' => $moldCostToman,
            'printCostToman' => $printCostToman,
            'accessoriesCostToman' => $input['accessoriesCostToman'],
            'otherCostToman' => $input['otherCostToman'],
            'baseCostToman' => $baseCostToman,
            'profitToman' => $profitToman,
            'subtotalToman' => $subtotalToman,
            'discountToman' => $discountToman,
            'afterDiscountToman' => $afterDiscountToman,
            'taxToman' => $taxToman,
            'finalTotalToman' => $afterDiscountToman + $taxToman,
        ];
    }

    /** نمایش ریال فقط در خروجی — مثل منبع بدون trunc: toman * 10 */
    public static function toRial(int|float $toman): int|float
    {
        return $toman * 10;
    }

    public static function boardSheetPrice(int|float $pricePerKgToman, int|float $sheetWeightKg): int
    {
        return self::jsRound($pricePerKgToman * $sheetWeightKg);
    }
}
