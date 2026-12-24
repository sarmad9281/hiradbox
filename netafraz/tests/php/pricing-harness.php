<?php
/**
 * هارنس differential برای src/shared/pricing.ts در برابر Pricing.php
 * ورودی: JSON آرایه‌ای از {fn, args[]} — خروجی: JSON آرایه‌ای از نتایج
 * (فقط برای تست parity؛ اجرا توسط tests/netafraz-pricing-parity.test.ts)
 */
declare(strict_types=1);

// هشدارها فقط به stderr تا stdout همیشه JSON خالص بماند
ini_set('display_errors', 'stderr');
error_reporting(E_ALL);

require __DIR__ . '/../../app/src/Support/Pricing.php';
require __DIR__ . '/../../app/src/Support/QuoteEngine.php';

use HiradBox\Support\Pricing;
use HiradBox\Support\QuoteEngine;

$raw = stream_get_contents(STDIN);
$cases = json_decode($raw, true);
if (!is_array($cases)) {
    fwrite(STDERR, "invalid input JSON\n");
    exit(1);
}

$results = [];
foreach ($cases as $case) {
    $fn = $case['fn'];
    $args = $case['args'] ?? [];
    try {
        switch ($fn) {
            case 'computeExpandedDimensions':
                $results[] = Pricing::computeExpandedDimensions($args[0], $args[1]);
                break;
            case 'boardSheetPrice':
                $results[] = Pricing::boardSheetPrice($args[0], $args[1]);
                break;
            case 'toRial':
                $results[] = Pricing::toRial($args[0]);
                break;
            case 'ceilSafe':
                $results[] = Pricing::ceilSafe((float) $args[0]);
                break;
            case 'round2':
                $results[] = Pricing::round2((float) $args[0]);
                break;
            case 'tierForQuantity':
                $results[] = Pricing::tierForQuantity((int) $args[0], $args[1]);
                break;
            case 'packSheet':
                $results[] = Pricing::packSheet($args[0], $args[1], (float) $args[2], (float) $args[3]);
                break;
            case 'layoutSinglePiece':
                $results[] = Pricing::layoutSinglePiece($args[0], (float) $args[1], (float) $args[2], $args[3] ?? 'base');
                break;
            case 'planBoardCutting':
                $results[] = Pricing::planBoardCutting($args[0]);
                break;
            case 'planCoverCutting':
                $results[] = Pricing::planCoverCutting($args[0]);
                break;
            case 'computePricing':
                $results[] = Pricing::computePricing($args[0]);
                break;
            case 'computeQuote':
                $results[] = QuoteEngine::computeQuote($args[0], $args[1], $args[2], $args[3]);
                break;
            case 'sheetsForSets':
                $results[] = Pricing::sheetsForSets($args[0], (int) $args[1]);
                break;
            case 'coverSheetsForSets':
                $results[] = Pricing::coverSheetsForSets($args[0], (int) $args[1]);
                break;
            default:
                $results[] = ['__error' => "unknown fn $fn"];
        }
    } catch (\Throwable $e) {
        fwrite(STDERR, 'CASE-ERROR ' . json_encode(['fn' => $fn, 'args' => $args], JSON_UNESCAPED_UNICODE) . ' :: ' . $e->getMessage() . "\n");
        $results[] = ['__error' => get_class($e) . ': ' . $e->getMessage()];
    }
}

echo json_encode($results, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
