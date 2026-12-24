import type {
  QuoteMutationResponse,
  QuotePreviewAnalysis,
  QuotePreviewResponse,
  QuotePublicResponse,
} from '../../shared/api-types';
import { hasPermission } from '../../shared/permissions';
import type { QuoteEngineResult } from '../../shared/quote-engine';
import type { AppSettings, QuoteStatus } from '../../shared/types';

/**
 * ساخت پاسخ‌های استعلام با سطح افشای مشخص.
 *
 * قاعده کلی: مجوزهای عملیاتی (`create_quotes`، `edit_drafts`، `finalize_quotes`،
 * `cancel_quotes`) فقط «اجازه انجام کار» می‌دهند و نباید راهی برای دیدن داده داخلی
 * باشند. داده داخلی (نرخ‌ها، ثابت‌های فرمول، شیت‌بندی، پرت، نقشه چیدمان، ریز هزینه،
 * snapshot و یادداشت داخلی) فقط با مجوز `view_workshop_analysis` بیرون می‌آید.
 */

interface MinimalQuoteRow {
  id: string;
  number: string;
  status: QuoteStatus;
  final_total_toman: number | null;
  updated_at: string;
  revision_of: string | null;
  created_at: string;
  finalized_at: string | null;
  revision_of_number: string | null;
  customer_note: string | null;
  width_mm: number;
  length_mm: number;
  base_height_mm: number;
  lid_height_mm: number;
  quantity: number;
}

/** پاسخ حداقلی عملیات‌های استعلام — بدون هیچ داده داخلی. */
export function toQuoteMutationResponse(row: MinimalQuoteRow): QuoteMutationResponse {
  return {
    quote: {
      id: row.id,
      number: row.number,
      status: row.status,
      finalTotalToman: row.final_total_toman,
      updatedAt: row.updated_at,
      revisionOf: row.revision_of,
    },
  };
}

/** همان ساختار پاسخ عمومی `GET /api/quotes/:id` برای بازاستفاده در پاسخ‌های دیگر. */
export function toQuotePublicFields(row: MinimalQuoteRow): QuotePublicResponse['quote'] {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finalizedAt: row.finalized_at,
    revisionOf: row.revision_of,
    revisionOfNumber: row.revision_of_number,
    customerNote: row.customer_note,
    finalTotalToman: row.final_total_toman,
    box: {
      widthMm: row.width_mm,
      lengthMm: row.length_mm,
      baseHeightMm: row.base_height_mm,
      lidHeightMm: row.lid_height_mm,
      quantity: row.quantity,
    },
  };
}

/**
 * پاسخ پیش‌نمایش: بخش عمومی همیشه، بخش تحلیلی فقط برای دارنده مجوز تحلیل کارگاه.
 * محدودسازی در Worker انجام می‌شود، نه در رابط کاربری.
 */
export function buildPreviewResponse(params: {
  user: { role: string; isPrimary?: boolean; permissions?: string[] | null };
  result: QuoteEngineResult;
  settings: AppSettings;
  /** ثابت‌های مؤثر (با overrideهای استعلام)؛ پیش‌فرض از settings خوانده می‌شود. */
  constants?: QuotePreviewAnalysis['constants'];
  boardRate: QuotePreviewAnalysis['boardRate'];
  lidBoardRate?: QuotePreviewAnalysis['lidBoardRate'];
  coverRate: QuotePreviewAnalysis['coverRate'];
}): QuotePreviewResponse {
  const { user, result, settings, boardRate, lidBoardRate, coverRate } = params;
  const response: QuotePreviewResponse = {
    totals: {
      ok: result.ok,
      errors: [...result.errors],
      warnings: [...result.warnings],
      finalTotalToman: result.totals.finalTotalToman,
      finalTotalRial: result.totals.finalTotalRial,
      unitPriceToman: result.totals.unitPriceToman,
      unitPriceRial: result.totals.unitPriceRial,
    },
  };

  if (hasPermission(user, 'view_workshop_analysis')) {
    response.analysis = {
      result,
      constants: params.constants ?? {
        boardTrimMm: settings.boardTrimMm,
        lidClearanceMm: settings.lidClearanceMm,
        coverTurnInMm: settings.coverTurnInMm,
      },
      boardRate,
      lidBoardRate,
      coverRate,
      settings,
    };
  }

  return response;
}
