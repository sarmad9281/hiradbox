import { describe, expect, it } from 'vitest';
import { computePricing, layoutSinglePiece, toRial } from '../src/shared/pricing';
import { calculateGlossyCoverSheetCosts, computeQuote, wastePercentForQuantity } from '../src/shared/quote-engine';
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
  it('مالک می‌تواند چرخش ۹۰ درجه را روشن یا خاموش کند', () => {
    const lid = { w: 280, h: 380 };
    const rotated = layoutSinglePiece(lid, 1200, 880, 'lid', true);
    const fixedDirection = layoutSinglePiece(lid, 1200, 880, 'lid', false);
    expect(rotated?.lidCount).toBe(9);
    expect(fixedDirection?.lidCount).toBe(8);
    expect(rotated?.rows.flatMap((row) => row.pieces).some((piece) => piece.rotated)).toBe(true);
    expect(fixedDirection?.rows.flatMap((row) => row.pieces).some((piece) => piece.rotated)).toBe(false);
  });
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
    kind: 'custom',
    sheetWidthMm: 500,
    sheetLengthMm: 700,
    pricePerSheetToman: 12000,
  };
  const quoteSettings = {
    coverPaperGsm: 130,
    coverPaperPricePerGramToman: 550,
    cellophanePricePerCm2Toman: 4,
    coverWasteTiers: [{ minQuantity: 1, percent: 0 }],
    fourColorZincPricePerPlateToman: 1_700_000,
    fourColorPrintTiers: [{ minQuantity: 1, ratePerBoxToman: 0 }],
    uvPricePerBoxToman: 4_500,
    uvMinimumQuantity: 1_000,
    uvStencilCostToman: 1_000_000,
  };
  const input = {
    widthMm: 200,
    lengthMm: 300,
    baseHeightMm: 50,
    lidHeightMm: 30,
    quantity: 1000,
    extraCoverSheets: 0,
    fourColorPrintEnabled: false,
    uvEnabled: false,
    uvAreaWidthCm: 0,
    uvAreaHeightCm: 0,
    uvFilmCostToman: 0,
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
    const result = computeQuote(input, constants, { board, cover }, quoteSettings);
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
    const result = computeQuote({ ...input, extraCoverSheets: 5 }, constants, { board, cover }, quoteSettings);
    expect(result.quantities.coverSheets).toBe(1005);
  });

  it('در چیدمان جداگانه روکش، هزینه هر دو گروه شیت را محاسبه می‌کند', () => {
    const result = computeQuote(
      { ...input, widthMm: 269, lengthMm: 269, baseHeightMm: 50, lidHeightMm: 47.5, quantity: 10 },
      constants,
      { board, cover },
      quoteSettings,
    );
    expect(result.ok).toBe(true);
    expect(result.coverPlan.pattern).toBe('separate-sheets');
    expect(result.quantities.coverSheets).toBe(20);
    expect(result.pricing.coverCostToman).toBe(20 * cover.pricePerSheetToman);
  });

  it('درصد خرابی پلکانی و تیراژ غیرمضرب را روی مقدار تولید اعمال می‌کند', () => {
    const settings = {
      ...quoteSettings,
      boardWasteTiers: [{ minQuantity: 1, percent: 12 }],
      coverWasteTiers: [{ minQuantity: 1, percent: 5 }],
    };
    const result = computeQuote({ ...input, quantity: 1001 }, constants, { board, cover }, settings);
    expect(result.quantities.wastePercent).toBe(5);
    expect(result.quantities.boardWastePercent).toBe(12);
    expect(result.quantities.piecesWithWaste).toBe(Math.ceil(1001 * 1.12));
    expect(result.quantities.boardSheets).toBe(Math.ceil(Math.ceil(1001 * 1.12) / 4));
  });

  it('وقتی قطعات جا نشوند ok=false و خطای فارسی برمی‌گرداند', () => {
    const result = computeQuote(input, constants, {
      board: { ...board, sheetWidthMm: 250, sheetLengthMm: 250 },
      cover,
    }, quoteSettings);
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
      quoteSettings,
    );
    const materials = 160000 * 250 + 12000 * 1000;
    const baseCost = materials + 1000000;
    const profit = Math.round(baseCost * 0.1);
    const afterDiscount = baseCost + profit - 500000;
    expect(result.pricing.baseCostToman).toBe(baseCost);
    expect(result.pricing.finalTotalToman).toBe(afterDiscount + Math.round(afterDiscount * 0.09));
  });

  it('هزینه پایه کاغذ گلاسه و سلفون را برای شیت‌های ۵۰×۷۰ و ۴۵×۶۰ درست محاسبه می‌کند', () => {
    const settings = {
      coverPaperGsm: 130,
      coverPaperPricePerGramToman: 550,
      cellophanePricePerCm2Toman: 4,
    };
    const sheet50x70 = calculateGlossyCoverSheetCosts(500, 700, settings);
    const sheet45x60 = calculateGlossyCoverSheetCosts(450, 600, settings);

    expect(sheet50x70).toEqual({ paperCostToman: 25_025, cellophaneCostToman: 14_000 });
    expect(sheet45x60).toEqual({ paperCostToman: 19_305, cellophaneCostToman: 10_800 });
    expect(Math.round((sheet50x70.paperCostToman + sheet50x70.cellophaneCostToman) * 1.15)).toBe(44_879);
    expect(Math.round((sheet45x60.paperCostToman + sheet45x60.cellophaneCostToman) * 1.15)).toBe(34_621);
  });

  it('پلکان خرابی بر اساس تیراژ مرزهای ۱۰۰۰، ۲۰۰۰، ۳۰۰۰ و ۴۰۰۰ را رعایت می‌کند', () => {
    const tiers = [
      { minQuantity: 1, percent: 15 },
      { minQuantity: 2000, percent: 8 },
      { minQuantity: 3000, percent: 7 },
      { minQuantity: 4000, percent: 6 },
    ];
    expect(wastePercentForQuantity(1000, tiers)).toBe(15);
    expect(wastePercentForQuantity(1999, tiers)).toBe(15);
    expect(wastePercentForQuantity(2000, tiers)).toBe(8);
    expect(wastePercentForQuantity(3000, tiers)).toBe(7);
    expect(wastePercentForQuantity(4000, tiers)).toBe(6);
    expect(wastePercentForQuantity(12000, tiers)).toBe(6);
  });

  it('چاپ چهاررنگ را با چهار زینک و نرخ جعبه‌ای تیراژمحور محاسبه می‌کند', () => {
    const settings = {
      ...quoteSettings,
      fourColorZincPricePerPlateToman: 1_700_000,
      fourColorPrintTiers: [
        { minQuantity: 1, ratePerBoxToman: 100 },
        { minQuantity: 1000, ratePerBoxToman: 50 },
      ],
    };
    const result = computeQuote(
      { ...input, fourColorPrintEnabled: true },
      constants,
      { board, cover },
      settings,
    );
    expect(result.ok).toBe(true);
    expect(result.pricing.fourColorPrintCostToman).toBe(50_000);
    expect(result.pricing.fourColorZincCostToman).toBe(6_800_000);
    expect(result.pricing.printCostToman).toBe(6_850_000);
  });

  it('UV را با نرخ هر جعبه، شابلون و فیلم دستی جداگانه محاسبه و حداقل تیراژ را کنترل می‌کند', () => {
    const uvInput = {
      ...input,
      uvEnabled: true,
      uvAreaWidthCm: 10,
      uvAreaHeightCm: 20,
      uvFilmCostToman: 350_000,
    };
    const result = computeQuote(uvInput, constants, { board, cover }, quoteSettings);
    expect(result.ok).toBe(true);
    expect(result.pricing.uvProductionCostToman).toBe(4_500_000);
    expect(result.pricing.uvStencilCostToman).toBe(1_000_000);
    expect(result.pricing.uvFilmCostToman).toBe(350_000);

    const belowMinimum = computeQuote(
      { ...uvInput, quantity: 999 },
      constants,
      { board, cover },
      quoteSettings,
    );
    expect(belowMinimum.ok).toBe(false);
    expect(belowMinimum.errors.join(' ')).toContain('حداقل تیراژ چاپ UV');
  });

  it('overrideهای همین استعلام (ثابت فرمول، پرت، چاپ/UV، سایز شیت) بر تنظیمات سراسری غلبه می‌کنند', () => {
    const result = computeQuote(
      {
        ...input,
        fourColorPrintEnabled: true,
        uvEnabled: true,
        uvAreaWidthCm: 10,
        uvAreaHeightCm: 20,
        uvFilmCostToman: 100_000,
        pricingOverrides: {
          boardTrimMm: 115,
          coverWastePercent: 10,
          boardWastePercent: 4,
          fourColorPrintRatePerBoxToman: 4500,
          fourColorZincPricePerPlateToman: 1_000_000,
          uvPricePerBoxToman: 3000,
          uvStencilCostToman: 500_000,
          cover: { sheetWidthMm: 700, sheetLengthMm: 500 },
        },
      },
      constants,
      { board, cover },
      quoteSettings,
    );
    expect(result.ok).toBe(true);
    // BOARD_TRIM=115: عرض مقوای کفی 200+2*50+115
    expect(result.dimensions.board.baseWidthMm).toBe(415);
    expect(result.dimensions.board.baseLengthMm).toBe(515);
    expect(result.quantities.wastePercent).toBe(10);
    expect(result.quantities.boardWastePercent).toBe(4);
    expect(result.pricing.fourColorPrintCostToman).toBe(4_500_000);
    expect(result.pricing.fourColorZincCostToman).toBe(4_000_000);
    expect(result.pricing.uvProductionCostToman).toBe(3_000_000);
    expect(result.pricing.uvStencilCostToman).toBe(500_000);
    expect(result.coverPlan.sheetWidthMm).toBe(700);
    expect(result.quantities.coverSheets).toBe(1000);
  });

  it('override سایز ورق مقوا چیدمان و تعداد ورق را برای همین استعلام تغییر می‌دهد', () => {
    const baseline = computeQuote(input, constants, { board, cover }, quoteSettings);
    expect(baseline.quantities.boardSheets).toBe(250);
    const result = computeQuote(
      {
        ...input,
        pricingOverrides: {
          baseBoard: { sheetLengthMm: 1760 },
          lidBoard: { sheetLengthMm: 1760 },
        },
      },
      constants,
      { board, cover },
      quoteSettings,
    );
    expect(result.ok).toBe(true);
    expect(result.quantities.boardSheets).toBe(125);
  });

  it('هزینه قالب از نرخ مقوای کفی می‌آید و override استعلام بر آن غلبه می‌کند', () => {
    const boardWithMold = { ...board, moldCostToman: 10_771_200 };
    const fromRate = computeQuote(input, constants, { board: boardWithMold, cover }, quoteSettings);
    expect(fromRate.ok).toBe(true);
    expect(fromRate.pricing.moldCostToman).toBe(10_771_200);
    const overridden = computeQuote(
      { ...input, pricingOverrides: { moldCostToman: 5_000_000 } },
      constants,
      { board: boardWithMold, cover },
      quoteSettings,
    );
    expect(overridden.pricing.moldCostToman).toBe(5_000_000);
    expect(overridden.totals.finalTotalToman - fromRate.totals.finalTotalToman).toBe(-5_771_200);
  });
});
