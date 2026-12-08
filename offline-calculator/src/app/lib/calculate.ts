/**
 * خط لوله محاسبه آفلاین.
 *
 * همان موتور پروژه آنلاین (`../engine/quote-engine` و `../engine/pricing`) را
 * صدا می‌زند؛ هیچ فرمول موازی یا نسخه دومی وجود ندارد.
 *
 * خروجی: یا خطاهای فارسی به‌ازای هر فیلد، یا نتیجه کامل محاسبه (هندسه، شیت‌بندی،
 * قیمت‌گذاری و جمع نهایی) که فقط در حافظه می‌ماند.
 */
import { computeQuote, type QuoteEngineResult } from '../../engine/quote-engine';
import type { FormulaConstants } from '../../engine/pricing';
import type { CalculatorForm, CoverRate, BoardRate, OfflineSettings } from './types';

export interface FieldErrors {
  [field: string]: string;
}

export interface CalculationOutcome {
  ok: boolean;
  fieldErrors: FieldErrors;
  result: QuoteEngineResult | null;
  board: BoardRate | null;
  cover: CoverRate | null;
}

export function formulaConstants(settings: OfflineSettings): FormulaConstants {
  return {
    boardTrimMm: settings.boardTrimMm,
    lidClearanceMm: settings.lidClearanceMm,
    coverTurnInMm: settings.coverTurnInMm,
  };
}

function numberOf(value: number | '', fallback = NaN): number {
  if (value === '') return fallback;
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** اعتبارسنجی ورودی با پیام‌های فارسی (هم‌رفتار با اعتبارسنجی نسخه آنلاین). */
export function validateForm(form: CalculatorForm, settings: OfflineSettings): FieldErrors {
  const errors: FieldErrors = {};

  if (!(numberOf(form.widthMm) > 0)) errors.widthMm = 'عرض داخلی جعبه باید بزرگ‌تر از صفر باشد.';
  if (!(numberOf(form.lengthMm) > 0)) errors.lengthMm = 'طول داخلی جعبه باید بزرگ‌تر از صفر باشد.';
  if (!(numberOf(form.baseHeightMm) > 0)) errors.baseHeightMm = 'ارتفاع کفی باید بزرگ‌تر از صفر باشد.';
  if (!(numberOf(form.lidHeightMm) > 0)) errors.lidHeightMm = 'ارتفاع درب باید بزرگ‌تر از صفر باشد.';

  const quantity = numberOf(form.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    errors.quantity = 'تعداد جعبه باید عدد صحیح مثبت باشد.';
  } else if (quantity > 1_000_000) {
    errors.quantity = 'تعداد جعبه بیش از حد مجاز است.';
  }

  const board = settings.boardRates.find((rate) => rate.id === form.boardRateId);
  if (!form.boardRateId) {
    errors.boardRateId = 'نوع مقوا را انتخاب کنید.';
  } else if (!board) {
    errors.boardRateId = 'نرخ مقوای انتخابی یافت نشد.';
  } else if (!board.active) {
    errors.boardRateId = 'نرخ مقوای انتخابی غیرفعال است.';
  } else if (!(board.pricePerKgToman > 0) || !(board.sheetWeightKg > 0) || board.sheetWidthMm <= 0 || board.sheetLengthMm <= 0) {
    errors.boardRateId = 'نرخ مقوای انتخابی کامل نیست (قیمت، وزن و ابعاد ورق را در پنل مدیریت ثبت کنید).';
  }

  const cover = settings.coverRates.find((rate) => rate.id === form.coverRateId);
  if (!form.coverRateId) {
    errors.coverRateId = 'نوع روکش را انتخاب کنید.';
  } else if (!cover) {
    errors.coverRateId = 'نرخ روکش انتخابی یافت نشد.';
  } else if (!cover.active) {
    errors.coverRateId = 'نرخ روکش انتخابی غیرفعال است.';
  } else if (!(cover.pricePerSheetToman > 0) || cover.sheetWidthMm <= 0 || cover.sheetLengthMm <= 0) {
    errors.coverRateId = 'نرخ روکش انتخابی کامل نیست (قیمت و ابعاد شیت را در پنل مدیریت ثبت کنید).';
  }

  const waste = numberOf(form.wastePercent, 0);
  if (!Number.isFinite(waste) || waste < 0 || waste > 100) {
    errors.wastePercent = 'درصد ضایعات باید بین ۰ تا ۱۰۰ باشد.';
  }

  const extraSheets = numberOf(form.extraCoverSheets, 0);
  if (!Number.isInteger(extraSheets) || extraSheets < 0) {
    errors.extraCoverSheets = 'تعداد شیت اضافه روکش باید عدد صحیح نامنفی باشد.';
  }

  const profit = numberOf(form.profitPercent, 0);
  if (!Number.isFinite(profit) || profit < -100 || profit > 1000) {
    errors.profitPercent = 'درصد سود نامعتبر است (بین ۱۰۰− تا ۱۰۰۰).';
  }

  const tax = numberOf(form.taxPercent, 0);
  if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
    errors.taxPercent = 'درصد مالیات باید بین ۰ تا ۱۰۰ باشد.';
  }

  const costFields: [keyof CalculatorForm, string][] = [
    ['servicesCostToman', 'خدمات و اجرت'],
    ['printCostToman', 'چاپ و سلفون'],
    ['accessoriesCostToman', 'متعلقات'],
    ['otherCostToman', 'سایر هزینه‌ها'],
    ['discountToman', 'تخفیف'],
  ];
  for (const [key, label] of costFields) {
    const value = numberOf(form[key] as number | '', 0);
    if (!Number.isFinite(value) || value < 0) errors[key] = `${label} نمی‌تواند منفی باشد.`;
  }

  return errors;
}

/** اجرای کامل محاسبه. ورودی نامعتبر → خطاهای فیلد، بدون فراخوانی موتور. */
export function calculate(form: CalculatorForm, settings: OfflineSettings): CalculationOutcome {
  const fieldErrors = validateForm(form, settings);
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors, result: null, board: null, cover: null };
  }

  const board = settings.boardRates.find((rate) => rate.id === form.boardRateId) ?? null;
  const cover = settings.coverRates.find((rate) => rate.id === form.coverRateId) ?? null;
  if (!board || !cover) {
    return { ok: false, fieldErrors, result: null, board, cover };
  }

  const result = computeQuote(
    {
      widthMm: numberOf(form.widthMm),
      lengthMm: numberOf(form.lengthMm),
      baseHeightMm: numberOf(form.baseHeightMm),
      lidHeightMm: numberOf(form.lidHeightMm),
      quantity: numberOf(form.quantity),
      wastePercent: numberOf(form.wastePercent, 0),
      extraCoverSheets: numberOf(form.extraCoverSheets, 0),
      servicesCostToman: numberOf(form.servicesCostToman, 0),
      printCostToman: numberOf(form.printCostToman, 0),
      accessoriesCostToman: numberOf(form.accessoriesCostToman, 0),
      otherCostToman: numberOf(form.otherCostToman, 0),
      discountToman: numberOf(form.discountToman, 0),
      profitPercent: numberOf(form.profitPercent, 0),
      taxEnabled: form.taxEnabled,
      taxPercent: numberOf(form.taxPercent, 0),
    },
    formulaConstants(settings),
    {
      board: {
        id: board.id,
        title: board.title,
        thicknessMm: board.thicknessMm,
        sheetWidthMm: board.sheetWidthMm,
        sheetLengthMm: board.sheetLengthMm,
        pricePerKgToman: board.pricePerKgToman,
        sheetWeightKg: board.sheetWeightKg,
      },
      cover: {
        id: cover.id,
        title: cover.title,
        kind: cover.kind,
        sheetWidthMm: cover.sheetWidthMm,
        sheetLengthMm: cover.sheetLengthMm,
        pricePerSheetToman: cover.pricePerSheetToman,
      },
    },
  );

  return { ok: true, fieldErrors: {}, result, board, cover };
}
