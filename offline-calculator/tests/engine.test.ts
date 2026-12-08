/**
 * تست‌های موتور محاسبه در نسخه آفلاین.
 *
 * این تست‌ها از تست‌های معتبر پروژه آنلاین (tests/formula.test.ts، tests/pricing.test.ts
 * و tests/packing.test.ts) تطبیق داده شده‌اند و همان اعداد مرجع را انتظار دارند.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMULA_CONSTANTS,
  computeExpandedDimensions,
  computePricing,
  toRial,
} from '../src/engine/pricing';
import { computeQuote } from '../src/engine/quote-engine';

const C = DEFAULT_FORMULA_CONSTANTS;
const box = { widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30 };

/** نرخ‌های مرجع همان تست‌های پروژه آنلاین */
const board = {
  id: 'b1',
  title: 'مقوا تست ۲ میلی‌متر',
  thicknessMm: 2,
  sheetWidthMm: 1200,
  sheetLengthMm: 880,
  pricePerKgToman: 50000,
  sheetWeightKg: 3.2,
};

const cover = {
  id: 'c1',
  title: 'گلاسه تست',
  kind: 'glossy',
  sheetWidthMm: 500,
  sheetLengthMm: 700,
  pricePerSheetToman: 12000,
};

describe('ثابت‌های پیش‌فرض فرمول', () => {
  it('آزادتر بودن درب ۵، دورریز مقوا ۱۵ و لب‌برگردان روکش ۳۱ میلی‌متر است', () => {
    expect(C.lidClearanceMm).toBe(5);
    expect(C.boardTrimMm).toBe(15);
    expect(C.coverTurnInMm).toBe(31);
  });
});

describe('ابعاد گسترده جعبه دوتکه', () => {
  it('مقوای کفی: W + 2×Hbase + BOARD_TRIM', () => {
    const dims = computeExpandedDimensions(box, C);
    expect(dims.board.baseWidthMm).toBe(200 + 2 * 50 + 15); // 315
    expect(dims.board.baseLengthMm).toBe(300 + 2 * 50 + 15); // 415
  });

  it('مقوای درب: W + LID_CLEARANCE + 2×Hlid + BOARD_TRIM', () => {
    const dims = computeExpandedDimensions(box, C);
    expect(dims.board.lidWidthMm).toBe(200 + 5 + 2 * 30 + 15); // 280
    expect(dims.board.lidLengthMm).toBe(300 + 5 + 2 * 30 + 15); // 380
  });

  it('روکش کفی: W + 2×Hbase + COVER_TURN_IN', () => {
    const dims = computeExpandedDimensions(box, C);
    expect(dims.cover.baseWidthMm).toBe(200 + 2 * 50 + 31); // 331
    expect(dims.cover.baseLengthMm).toBe(300 + 2 * 50 + 31); // 431
  });
});

describe('قیمت‌گذاری', () => {
  const base = {
    boardPricePerSheetToman: 160000,
    boardSheets: 250,
    coverPricePerSheetToman: 12000,
    coverSheets: 1000,
    servicesCostToman: 0,
    printCostToman: 0,
    accessoriesCostToman: 0,
    otherCostToman: 0,
    discountToman: 0,
    profitPercent: 0,
    taxEnabled: false,
    taxPercent: 0,
  };

  it('هزینه مقوا و روکش = قیمت واحد × تعداد', () => {
    const result = computePricing(base);
    expect(result.boardCostToman).toBe(160000 * 250);
    expect(result.coverCostToman).toBe(12000 * 1000);
  });

  it('سود روی جمع پایه، تخفیف بعد از سود و مالیات بعد از تخفیف', () => {
    const result = computePricing({
      ...base,
      profitPercent: 20,
      discountToman: 1000000,
      taxEnabled: true,
      taxPercent: 9,
    });
    const profit = Math.round(result.baseCostToman * 0.2);
    expect(result.profitToman).toBe(profit);
    expect(result.afterDiscountToman).toBe(result.baseCostToman + profit - 1000000);
    expect(result.taxToman).toBe(Math.round(result.afterDiscountToman * 0.09));
    expect(result.finalTotalToman).toBe(result.afterDiscountToman + result.taxToman);
  });

  it('تبدیل تومان به ریال ×۱۰ است', () => {
    expect(toRial(52000000)).toBe(520000000);
  });
});

describe('موتور کامل — مثال مرجع پروژه', () => {
  const input = {
    ...box,
    quantity: 1000,
    wastePercent: 0,
    extraCoverSheets: 0,
    servicesCostToman: 0,
    printCostToman: 0,
    accessoriesCostToman: 0,
    otherCostToman: 0,
    discountToman: 0,
    profitPercent: 0,
    taxEnabled: false,
    taxPercent: 0,
  };

  it('جعبه ۲۰۰×۳۰۰×۵۰×۳۰ با تیراژ ۱۰۰۰ → ۲۵۰ ورق مقوا و مبلغ ۵۲٬۰۰۰٬۰۰۰ تومان', () => {
    const result = computeQuote(input, C, { board, cover });
    expect(result.ok).toBe(true);
    expect(result.quantities.boardSheets).toBe(250);
    expect(result.totals.finalTotalToman).toBe(52000000);
    expect(result.dimensions.board.baseWidthMm).toBe(315);
    expect(result.dimensions.board.lidLengthMm).toBe(380);
  });

  it('همان مثال با سود ۲۰٪ و مالیات ۹٪ بزرگ‌تر از مبلغ پایه است', () => {
    const result = computeQuote({ ...input, profitPercent: 20, taxEnabled: true, taxPercent: 9 }, C, { board, cover });
    expect(result.ok).toBe(true);
    expect(result.totals.finalTotalToman).toBeGreaterThan(52000000);
    expect(result.totals.unitPriceToman).toBe(
      Math.round(result.totals.finalTotalToman / 1000),
    );
  });

  it('ابعاد بزرگ‌تر از ورق استاندارد خطای فارسی می‌دهد، نه قیمت غلط', () => {
    const result = computeQuote({ ...input, widthMm: 5000, lengthMm: 5000 }, C, { board, cover });
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.join(' ')).toMatch(/[\u0600-\u06FF]/);
  });

  it('شیت‌بندی deterministic است: دو اجرای یکسان نتیجه یکسان', () => {
    const a = computeQuote(input, C, { board, cover });
    const b = computeQuote(input, C, { board, cover });
    expect(a.quantities).toEqual(b.quantities);
    expect(a.totals).toEqual(b.totals);
    expect(a.pricing).toEqual(b.pricing);
  });
});
