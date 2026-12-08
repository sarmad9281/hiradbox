/**
 * خط لوله محاسبه آفلاین.
 *
 * ورودی فرم → اعتبارسنجی فارسی → موتور مستقل آفلاین (`src/engine`).
 * هیچ داده‌ای از سفارش یا نتیجه بیرون از حافظه نمی‌رود.
 */
import { computeQuote, type QuoteEngineResult } from '../../engine/quote-engine';
import type { FormulaConstants } from '../../engine/geometry';
import type { CalculatorForm, OfflineSettings } from './types';
import { NO_RATES_MESSAGE, isBoardRateComplete, isCoverRateComplete } from './storage';

export interface FieldErrors {
  [field: string]: string;
}

export interface CalculationOutcome {
  ok: boolean;
  fieldErrors: FieldErrors;
  result: QuoteEngineResult | null;
  boardTitle: string | null;
  coverTitle: string | null;
}

export function formulaConstants(settings: OfflineSettings): FormulaConstants {
  return { ...settings.formula };
}

function numberOf(value: number | '', fallback = NaN): number {
  if (value === '') return fallback;
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * اعتبارسنجی فارسی؛ نام فیلدها برای نمایش کنار همان فیلد استفاده می‌شود.
 * پیام‌ها همه فارسی‌اند و به کاربر می‌گویند چه کاری انجام دهد.
 */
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
  if (settings.boardRates.length === 0) {
    errors.boardRateId = NO_RATES_MESSAGE;
  } else if (!form.boardRateId) {
    errors.boardRateId = 'نوع مقوا را انتخاب کنید.';
  } else if (!board) {
    errors.boardRateId = 'نرخ مقوای انتخابی یافت نشد.';
  } else if (!board.active) {
    errors.boardRateId = 'نرخ مقوای انتخابی غیرفعال است.';
  } else if (!isBoardRateComplete(board)) {
    errors.boardRateId = 'نرخ مقوای انتخابی کامل نیست (قیمت، وزن و ابعاد ورق را در پنل مدیریت ثبت کنید).';
  }

  const cover = settings.coverRates.find((rate) => rate.id === form.coverRateId);
  if (settings.coverRates.length === 0) {
    errors.coverRateId = NO_RATES_MESSAGE;
  } else if (!form.coverRateId) {
    errors.coverRateId = 'نوع روکش را انتخاب کنید.';
  } else if (!cover) {
    errors.coverRateId = 'نرخ روکش انتخابی یافت نشد.';
  } else if (!cover.active) {
    errors.coverRateId = 'نرخ روکش انتخابی غیرفعال است.';
  } else if (!isCoverRateComplete(cover)) {
    errors.coverRateId = 'نرخ روکش انتخابی کامل نیست (قیمت و ابعاد شیت را در پنل مدیریت ثبت کنید).';
  }

  const waste = numberOf(form.wastePercent, 0);
  if (!Number.isFinite(waste) || waste < 0 || waste > 100) {
    errors.wastePercent = 'درصد ضایعات روکش باید بین ۰ تا ۱۰۰ باشد.';
  }

  const profit = numberOf(form.profitPercent, 0);
  if (!Number.isFinite(profit) || profit < 0 || profit > 1000) {
    errors.profitPercent = 'درصد سود باید بین ۰ تا ۱۰۰۰ باشد.';
  }

  const tax = numberOf(form.taxPercent, 0);
  if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
    errors.taxPercent = 'درصد مالیات باید بین ۰ تا ۱۰۰ باشد.';
  }

  const costFields: [keyof CalculatorForm, string][] = [
    ['printRateToman', 'نرخ چاپ'],
    ['serlonRateToman', 'نرخ سلفون'],
    ['servicesCostToman', 'اجرت'],
    ['dieCostToman', 'قالب'],
    ['clicheCostToman', 'کلیشه'],
    ['foilCostToman', 'طلاکوب'],
    ['accessoriesCostToman', 'متعلقات'],
    ['shippingCostToman', 'حمل'],
    ['otherCostToman', 'سایر هزینه‌ها'],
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
    return { ok: false, fieldErrors, result: null, boardTitle: null, coverTitle: null };
  }

  const board = settings.boardRates.find((rate) => rate.id === form.boardRateId);
  const cover = settings.coverRates.find((rate) => rate.id === form.coverRateId);
  if (!board || !cover) {
    return { ok: false, fieldErrors, result: null, boardTitle: null, coverTitle: null };
  }

  const result = computeQuote(
    {
      widthMm: numberOf(form.widthMm),
      lengthMm: numberOf(form.lengthMm),
      baseHeightMm: numberOf(form.baseHeightMm),
      lidHeightMm: numberOf(form.lidHeightMm),
      quantity: numberOf(form.quantity),
      wastePercent: numberOf(form.wastePercent, 0),
      extraCoverSheets: 0,
      printRateToman: numberOf(form.printRateToman, 0),
      printMode: form.printMode,
      serlonRateToman: numberOf(form.serlonRateToman, 0),
      serlonMode: form.serlonMode,
      servicesCostToman: numberOf(form.servicesCostToman, 0),
      dieCostToman: numberOf(form.dieCostToman, 0),
      clicheCostToman: numberOf(form.clicheCostToman, 0),
      foilCostToman: numberOf(form.foilCostToman, 0),
      accessoriesCostToman: numberOf(form.accessoriesCostToman, 0),
      shippingCostToman: numberOf(form.shippingCostToman, 0),
      otherCostToman: numberOf(form.otherCostToman, 0),
      profitPercent: numberOf(form.profitPercent, 0),
      taxEnabled: form.taxEnabled,
      taxPercent: numberOf(form.taxPercent, 0),
    },
    formulaConstants(settings),
    {
      board: {
        id: board.id,
        title: board.title,
        sheetWidthMm: board.sheetWidthMm,
        sheetLengthMm: board.sheetLengthMm,
        pricePerKgToman: board.pricePerKgToman,
        sheetWeightKg: board.sheetWeightKg,
      },
      cover: {
        id: cover.id,
        title: cover.title,
        sheetWidthMm: cover.sheetWidthMm,
        sheetLengthMm: cover.sheetLengthMm,
        pricePerSheetToman: cover.pricePerSheetToman,
      },
    },
  );

  return { ok: result.ok, fieldErrors: {}, result, boardTitle: board.title, coverTitle: cover.title };
}
