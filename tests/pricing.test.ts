import { describe, expect, it } from 'vitest';
import { computePricing, toRial } from '../src/shared/pricing';
import { computeQuote } from '../src/shared/quote-engine';
import { DEFAULT_FORMULA_CONSTANTS, computeExpandedDimensions } from '../src/shared/pricing';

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

describe('قیمت‌گذاری', () => {
  it('هزینه مقوا = قیمت ورق × تعداد ورق', () => {
    const result = computePricing(base);
    expect(result.boardCostToman).toBe(160000 * 250);
  });

  it('هزینه روکش = قیمت شیت × تعداد شیت', () => {
    const result = computePricing(base);
    expect(result.coverCostToman).toBe(12000 * 1000);
  });

  it('جمع پایه شامل هزینه‌های دستی است', () => {
    const result = computePricing({
      ...base,
      servicesCostToman: 1000000,
      printCostToman: 500000,
      accessoriesCostToman: 200000,
      otherCostToman: 100000,
    });
    expect(result.baseCostToman).toBe(160000 * 250 + 12000 * 1000 + 1800000);
  });

  it('سود درصدی روی جمع پایه اعمال می‌شود', () => {
    const result = computePricing({ ...base, profitPercent: 10 });
    expect(result.profitToman).toBe(Math.round(result.baseCostToman * 0.1));
    expect(result.subtotalToman).toBe(result.baseCostToman + result.profitToman);
  });

  it('تخفیف بعد از سود و قبل از مالیات کسر می‌شود', () => {
    const result = computePricing({
      ...base,
      profitPercent: 20,
      discountToman: 1000000,
      taxEnabled: true,
      taxPercent: 9,
    });
    const baseCost = result.baseCostToman;
    const profit = Math.round(baseCost * 0.2);
    expect(result.profitToman).toBe(profit);
    expect(result.afterDiscountToman).toBe(baseCost + profit - 1000000);
    expect(result.taxToman).toBe(Math.round(result.afterDiscountToman * 0.09));
    expect(result.finalTotalToman).toBe(result.afterDiscountToman + result.taxToman);
  });

  it('مالیات اختیاری است و در حالت غیرفعال صفر می‌شود', () => {
    const withTax = computePricing({ ...base, taxEnabled: true, taxPercent: 9 });
    const withoutTax = computePricing({ ...base, taxEnabled: false, taxPercent: 9 });
    expect(withTax.taxToman).toBeGreaterThan(0);
    expect(withoutTax.taxToman).toBe(0);
    expect(withoutTax.finalTotalToman).toBe(withTax.afterDiscountToman);
  });

  it('تخفیف بیشتر از مبلغ قابل پرداخت محدود می‌شود', () => {
    const result = computePricing({ ...base, discountToman: 999_999_999_999 });
    expect(result.discountToman).toBe(result.subtotalToman);
    expect(result.finalTotalToman).toBeGreaterThanOrEqual(0);
  });

  it('همه مبالغ عدد صحیح تومان هستند', () => {
    const result = computePricing({ ...base, profitPercent: 7.35, taxEnabled: true, taxPercent: 9.5 });
    for (const value of Object.values(result)) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it('تبدیل تومان به ریال فقط برای نمایش', () => {
    const result = computePricing(base);
    expect(toRial(result.finalTotalToman)).toBe(result.finalTotalToman * 10);
  });
});

describe('موتور محاسبه استعلام', () => {
  const constants = DEFAULT_FORMULA_CONSTANTS;
  const board = {
    id: 'board-1',
    title: 'مقوا',
    thicknessMm: 2,
    sheetWidthMm: 1200,
    sheetLengthMm: 880,
    pricePerKgToman: 50000,
    sheetWeightKg: 3.2,
  };
  const cover = {
    id: 'cover-1',
    title: 'گلاسه',
    kind: 'glossy',
    sheetWidthMm: 500,
    sheetLengthMm: 700,
    pricePerSheetToman: 12000,
  };
  const input = {
    widthMm: 200,
    lengthMm: 300,
    baseHeightMm: 50,
    lidHeightMm: 30,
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

  it('مثال مرجع را کامل محاسبه می‌کند', () => {
    const result = computeQuote(input, constants, { board, cover });
    const dims = computeExpandedDimensions(input, constants);
    expect(result.ok).toBe(true);
    expect(result.dimensions).toEqual(dims);
    expect(result.chosenBoardPlan?.pattern).toBe('combined');
    expect(result.chosenBoardPlan?.setsPerSheet).toBe(4);
    expect(result.quantities.boardSheets).toBe(250);
    expect(result.quantities.coverSheets).toBe(1000);
    expect(result.pricing.boardCostToman).toBe(160000 * 250);
    expect(result.pricing.coverCostToman).toBe(12000 * 1000);
    expect(result.totals.finalTotalToman).toBe(160000 * 250 + 12000 * 1000);
    expect(result.totals.finalTotalRial).toBe(result.totals.finalTotalToman * 10);
    expect(result.totals.unitPriceToman).toBe(Math.round(result.totals.finalTotalToman / 1000));
  });

  it('شیت اضافه روکش به تعداد شیت اضافه می‌کند', () => {
    const result = computeQuote({ ...input, extraCoverSheets: 5 }, constants, { board, cover });
    expect(result.quantities.coverSheets).toBe(1005);
  });

  it('در چیدمان جداگانه روکش، هزینه هر دو گروه شیت را محاسبه می‌کند', () => {
    const result = computeQuote(
      { ...input, widthMm: 269, lengthMm: 269, baseHeightMm: 50, lidHeightMm: 47.5, quantity: 10 },
      constants,
      { board, cover },
    );
    expect(result.ok).toBe(true);
    expect(result.coverPlan.pattern).toBe('separate-sheets');
    expect(result.quantities.coverSheets).toBe(20);
    expect(result.pricing.coverCostToman).toBe(20 * cover.pricePerSheetToman);
  });

  it('ضایعات و تیراژ غیرمضرب در تعداد ورق لحاظ می‌شوند', () => {
    const result = computeQuote(
      { ...input, quantity: 1001, wastePercent: 5 },
      constants,
      { board, cover },
    );
    expect(result.quantities.piecesWithWaste).toBe(Math.ceil(1001 * 1.05));
    expect(result.quantities.boardSheets).toBe(Math.ceil(Math.ceil(1001 * 1.05) / 4));
  });

  it('وقتی قطعات جا نشوند ok=false و خطای فارسی برمی‌گرداند', () => {
    const result = computeQuote(input, constants, {
      board: { ...board, sheetWidthMm: 250, sheetLengthMm: 250 },
      cover,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.totals.finalTotalToman).toBe(0);
  });

  it('هزینه دستی، سود و مالیات در مبلغ نهایی اثر می‌گذارند', () => {
    const result = computeQuote(
      {
        ...input,
        servicesCostToman: 1000000,
        profitPercent: 10,
        taxEnabled: true,
        taxPercent: 9,
        discountToman: 500000,
      },
      constants,
      { board, cover },
    );
    const materials = 160000 * 250 + 12000 * 1000;
    const baseCost = materials + 1000000;
    const profit = Math.round(baseCost * 0.1);
    const afterDiscount = baseCost + profit - 500000;
    expect(result.pricing.baseCostToman).toBe(baseCost);
    expect(result.pricing.finalTotalToman).toBe(afterDiscount + Math.round(afterDiscount * 0.09));
  });
});
