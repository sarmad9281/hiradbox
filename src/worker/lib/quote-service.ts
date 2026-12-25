import type { QuoteEngineInput, QuoteEngineMaterials, QuoteEngineResult } from '../../shared/quote-engine';
import { computeQuote } from '../../shared/quote-engine';
import type { AppSettings, BoardRate, CoverRate, QuoteBoardOverride, QuotePricingOverrides } from '../../shared/types';
import { mapBoardRate, mapCoverRate, type BoardRateRow, type CoverRateRow } from './db';
import { formulaConstantsFromSettings } from './settings';
import { validationError } from '../../shared/errors';

export interface LoadedMaterials {
  board: BoardRate;
  baseBoard: BoardRate;
  lidBoard: BoardRate;
  cover: CoverRate;
}

export async function loadActiveRate(
  db: D1Database,
  table: 'board_rates' | 'cover_rates',
  id: string,
): Promise<BoardRate | CoverRate | null> {
  if (table === 'board_rates') {
    const row = await db.prepare('SELECT * FROM board_rates WHERE id = ?').bind(id).first<BoardRateRow>();
    return row ? mapBoardRate(row) : null;
  }
  const row = await db.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(id).first<CoverRateRow>();
  return row ? mapCoverRate(row) : null;
}

export function assertRateUsable(board: BoardRate | null, cover: CoverRate | null): LoadedMaterials {
  if (!board) {
    throw validationError('نرخ مقوا معتبر نیست.', { boardRateId: 'نرخ مقوای انتخابی یافت نشد.' });
  }
  if (!board.active) {
    throw validationError('نرخ مقوا معتبر نیست.', {
      boardRateId: 'نرخ مقوای انتخابی غیرفعال است. یک نرخ فعال انتخاب کنید.',
    });
  }
  if (!(board.pricePerKgToman > 0) || !(board.sheetWeightKg > 0) || board.sheetWidthMm <= 0 || board.sheetLengthMm <= 0) {
    throw validationError('نرخ مقوا معتبر نیست.', {
      boardRateId: 'نرخ مقوای انتخابی کامل نیست (قیمت، وزن و ابعاد ورق باید ثبت شده باشد).',
    });
  }
  if (!cover) {
    throw validationError('نرخ روکش معتبر نیست.', { coverRateId: 'نرخ روکش انتخابی یافت نشد.' });
  }
  if (!cover.active) {
    throw validationError('نرخ روکش معتبر نیست.', {
      coverRateId: 'نرخ روکش انتخابی غیرفعال است. یک نرخ فعال انتخاب کنید.',
    });
  }
  if ((cover.kind !== 'glossy' && !(cover.pricePerSheetToman > 0)) || cover.sheetWidthMm <= 0 || cover.sheetLengthMm <= 0) {
    throw validationError('نرخ روکش معتبر نیست.', {
      coverRateId: 'نرخ روکش انتخابی کامل نیست (برای غیرگلاسه قیمت و برای همه انواع ابعاد شیت لازم است).',
    });
  }
  return { board, baseBoard: board, lidBoard: board, cover };
}

export function assertDualRatesUsable(base: BoardRate | null, lid: BoardRate | null, cover: CoverRate | null): LoadedMaterials {
  const baseMaterials = assertRateUsable(base, cover);
  const lidMaterials = assertRateUsable(lid, cover);
  return { board: baseMaterials.board, baseBoard: baseMaterials.board, lidBoard: lidMaterials.board, cover: baseMaterials.cover };
}

export function materialsForEngine(materials: LoadedMaterials): QuoteEngineMaterials {
  return {
    board: {
      id: materials.board.id,
      title: materials.board.title,
      thicknessMm: materials.board.thicknessMm,
      sheetWidthMm: materials.board.sheetWidthMm,
      sheetLengthMm: materials.board.sheetLengthMm,
      pricePerKgToman: materials.board.pricePerKgToman,
      sheetWeightKg: materials.board.sheetWeightKg,
      moldCostToman: materials.board.moldCostToman ?? 0,
    },
    baseBoard: { ...{
      id: materials.baseBoard.id, title: materials.baseBoard.title, thicknessMm: materials.baseBoard.thicknessMm,
      sheetWidthMm: materials.baseBoard.sheetWidthMm, sheetLengthMm: materials.baseBoard.sheetLengthMm,
      pricePerKgToman: materials.baseBoard.pricePerKgToman, sheetWeightKg: materials.baseBoard.sheetWeightKg,
      moldCostToman: materials.baseBoard.moldCostToman ?? 0,
    } },
    lidBoard: {
      id: materials.lidBoard.id, title: materials.lidBoard.title, thicknessMm: materials.lidBoard.thicknessMm,
      sheetWidthMm: materials.lidBoard.sheetWidthMm, sheetLengthMm: materials.lidBoard.sheetLengthMm,
      pricePerKgToman: materials.lidBoard.pricePerKgToman, sheetWeightKg: materials.lidBoard.sheetWeightKg,
    },
    cover: {
      id: materials.cover.id,
      title: materials.cover.title,
      kind: materials.cover.kind,
      sheetWidthMm: materials.cover.sheetWidthMm,
      sheetLengthMm: materials.cover.sheetLengthMm,
      pricePerSheetToman: materials.cover.pricePerSheetToman,
    },
  };
}

/** اعمال overrideهای موادِ همین استعلام روی نرخ‌های انتخابی (برای نمایش و snapshot). */
export function withMaterialOverrides(
  materials: LoadedMaterials,
  overrides: QuotePricingOverrides | null | undefined,
): LoadedMaterials {
  const applyBoard = (rate: BoardRate, over: QuoteBoardOverride | null | undefined): BoardRate => {
    if (!over) return rate;
    const next = { ...rate };
    if (over.sheetWidthMm !== undefined) next.sheetWidthMm = over.sheetWidthMm;
    if (over.sheetLengthMm !== undefined) next.sheetLengthMm = over.sheetLengthMm;
    if (over.pricePerKgToman !== undefined) next.pricePerKgToman = over.pricePerKgToman;
    if (over.sheetWeightKg !== undefined) next.sheetWeightKg = over.sheetWeightKg;
    if (over.thicknessMm !== undefined) next.thicknessMm = over.thicknessMm as BoardRate['thicknessMm'];
    if (over.moldCostToman !== undefined) next.moldCostToman = over.moldCostToman;
    return next;
  };
  const baseBoard = applyBoard(materials.baseBoard, overrides?.baseBoard);
  const lidBoard = applyBoard(materials.lidBoard, overrides?.lidBoard);
  const cover = overrides?.cover
    ? {
        ...materials.cover,
        ...(overrides.cover.sheetWidthMm !== undefined ? { sheetWidthMm: overrides.cover.sheetWidthMm } : {}),
        ...(overrides.cover.sheetLengthMm !== undefined ? { sheetLengthMm: overrides.cover.sheetLengthMm } : {}),
        ...(overrides.cover.pricePerSheetToman !== undefined ? { pricePerSheetToman: overrides.cover.pricePerSheetToman } : {}),
      }
    : materials.cover;
  return { board: baseBoard, baseBoard, lidBoard, cover };
}

export function runEngine(
  input: QuoteEngineInput,
  settings: AppSettings,
  materials: LoadedMaterials,
): QuoteEngineResult {
  return computeQuote(input, formulaConstantsFromSettings(settings), materialsForEngine(materials), settings);
}

export type QuoteCalculationInput = QuoteEngineInput;

/** اعتبارسنجی منطقی ورودی‌های سفارش که در لایه schema انجام نمی‌شود */
/** ذخیره استعلام (پیش‌نویس یا ویرایش) باید با سایز شیت روکشِ صریحِ انتخاب‌شده باشد؛
 * پیش‌نمایش عمداً بدون این الزام است تا حین پر کردن فرم، اعداد زنده دیده شوند. */
export function assertCoverSheetSizeChosen(overrides: QuotePricingOverrides | null | undefined): void {
  const cover = overrides?.cover;
  if (cover?.sheetWidthMm === undefined || cover?.sheetLengthMm === undefined) {
    throw validationError('سایز شیت روکش انتخاب نشده است.', {
      'pricingOverrides.cover.sheetWidthMm': 'سایز شیت روکش را انتخاب کنید.',
    });
  }
}

export function validateQuoteInput(input: QuoteCalculationInput): void {
  const fields: Record<string, string> = {};
  if (!(input.widthMm > 0)) fields.widthMm = 'عرض جعبه باید بزرگ‌تر از صفر باشد.';
  if (!(input.lengthMm > 0)) fields.lengthMm = 'طول جعبه باید بزرگ‌تر از صفر باشد.';
  if (!(input.baseHeightMm > 0)) fields.baseHeightMm = 'ارتفاع کفی باید بزرگ‌تر از صفر باشد.';
  if (!(input.lidHeightMm > 0)) fields.lidHeightMm = 'ارتفاع درب باید بزرگ‌تر از صفر باشد.';
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) fields.quantity = 'تیراژ باید عدد صحیح مثبت باشد.';
  if (input.quantity > 1_000_000) fields.quantity = 'تیراژ بیش از حد مجاز است.';
  if (!Number.isInteger(input.extraCoverSheets) || input.extraCoverSheets < 0) {
    fields.extraCoverSheets = 'تعداد شیت اضافه روکش باید عدد صحیح نامنفی باشد.';
  }
  if (input.profitPercent < -100 || input.profitPercent > 1000) fields.profitPercent = 'درصد سود نامعتبر است.';
  if (input.taxPercent < 0 || input.taxPercent > 100) fields.taxPercent = 'درصد مالیات باید بین ۰ تا ۱۰۰ باشد.';
  if (!Number.isFinite(input.uvAreaWidthCm) || input.uvAreaWidthCm < 0) fields.uvAreaWidthCm = 'عرض سطح UV معتبر نیست.';
  if (!Number.isFinite(input.uvAreaHeightCm) || input.uvAreaHeightCm < 0) fields.uvAreaHeightCm = 'طول سطح UV معتبر نیست.';
  if (input.uvEnabled && input.uvAreaWidthCm <= 0) fields.uvAreaWidthCm = 'عرض سطح UV باید بیشتر از صفر باشد.';
  if (input.uvEnabled && input.uvAreaHeightCm <= 0) fields.uvAreaHeightCm = 'طول سطح UV باید بیشتر از صفر باشد.';
  if (!Number.isFinite(input.uvFilmCostToman) || input.uvFilmCostToman < 0) fields.uvFilmCostToman = 'مبلغ فیلم UV معتبر نیست.';
  for (const key of [
    'servicesCostToman',
    'printCostToman',
    'uvFilmCostToman',
    'accessoriesCostToman',
    'otherCostToman',
    'discountToman',
  ] as const) {
    if (!Number.isFinite(input[key]) || input[key] < 0) {
      fields[key] = 'مبلغ نمی‌تواند منفی باشد.';
    }
  }
  if (Object.keys(fields).length > 0) {
    throw validationError('اطلاعات سفارش معتبر نیست.', fields);
  }
}
