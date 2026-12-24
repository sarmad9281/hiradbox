<?php
/**
 * ساخت پاسخ‌های استعلام با سطح افشای مشخص — پورت src/worker/lib/quote-payloads.ts
 *
 * قاعده کلی: مجوزهای عملیاتی فقط «اجازه انجام کار» می‌دهند؛ داده داخلی فقط با
 * مجوز view_workshop_analysis بیرون می‌آید (محدودسازی سمت سرور).
 */
declare(strict_types=1);

namespace HiradBox\Support;

final class QuotePayloads
{
    /** پاسخ حداقلی عملیات‌های استعلام — بدون هیچ داده داخلی */
    public static function toQuoteMutationResponse(array $row): array
    {
        return [
            'quote' => [
                'id' => $row['id'],
                'number' => $row['number'],
                'status' => $row['status'],
                'finalTotalToman' => $row['final_total_toman'],
                'updatedAt' => $row['updated_at'],
                'revisionOf' => $row['revision_of'],
            ],
        ];
    }

    /** همان ساختار پاسخ عمومی GET /api/quotes/:id */
    public static function toQuotePublicFields(array $row): array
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
            'finalTotalToman' => $row['final_total_toman'],
            'box' => [
                'widthMm' => $row['width_mm'],
                'lengthMm' => $row['length_mm'],
                'baseHeightMm' => $row['base_height_mm'],
                'lidHeightMm' => $row['lid_height_mm'],
                'quantity' => $row['quantity'],
            ],
        ];
    }

    /**
     * پاسخ پیش‌نمایش: بخش عمومی همیشه، بخش تحلیلی فقط برای دارندهٔ مجوز تحلیل کارگاه.
     * @param array{role:string,isPrimary?:bool,permissions?:?array} $user
     */
    public static function buildPreviewResponse(array $user, array $result, array $settings, ?array $boardRate, ?array $coverRate, ?array $lidBoardRate = null, ?array $constants = null): array
    {
        $response = [
            'totals' => [
                'ok' => $result['ok'],
                'errors' => $result['errors'],
                'warnings' => $result['warnings'],
                'finalTotalToman' => $result['totals']['finalTotalToman'],
                'finalTotalRial' => $result['totals']['finalTotalRial'],
                'unitPriceToman' => $result['totals']['unitPriceToman'],
                'unitPriceRial' => $result['totals']['unitPriceRial'],
            ],
        ];

        if (Permissions::has($user, 'view_workshop_analysis')) {
            $response['analysis'] = [
                'result' => $result,
                'constants' => $constants ?? [
                    'boardTrimMm' => $settings['boardTrimMm'],
                    'lidClearanceMm' => $settings['lidClearanceMm'],
                    'coverTurnInMm' => $settings['coverTurnInMm'],
                ],
                'boardRate' => $boardRate,
                'lidBoardRate' => $lidBoardRate ?? $boardRate,
                'coverRate' => $coverRate,
                'settings' => $settings,
            ];
        }

        return $response;
    }
}
