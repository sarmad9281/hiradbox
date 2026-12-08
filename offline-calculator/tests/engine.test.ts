/**
 * تست‌های موتور آفلاین — مطابق بند ۱۷ سند (موارد ۵ تا ۲۲).
 * اعداد مرجع از خود سند گرفته شده‌اند؛ نرخ‌های تست فقط داخل تست تعریف می‌شوند.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_FORMULA_CONSTANTS, computeExpandedDimensions } from '../src/engine/geometry';
import { packSheet, placementsFit, planBoardCutting, planCoverCutting } from '../src/engine/layout';
import { boardSheetPrice, computePricing } from '../src/engine/pricing';
import { computeQuote } from '../src/engine/quote-engine';
import { fromMicro, percentOf, toMicro } from '../src/engine/money';

const C = DEFAULT_FORMULA_CONSTANTS;
const BOX = { widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30 };

const BOARD = {
  id: 'b',
  title: 'مقوا تست',
  sheetWidthMm: 1200,
  sheetLengthMm: 880,
  pricePerKgToman: 50000,
  sheetWeightKg: 3,
};
const COVER = { id: 'c', title: 'روکش تست', sheetWidthMm: 500, sheetLengthMm: 700, pricePerSheetToman: 12000 };

function quote(overrides: Partial<Parameters<typeof computeQuote>[0]> = {}, board = BOARD, cover = COVER) {
  return computeQuote(
    {
      widthMm: 200,
      lengthMm: 300,
      baseHeightMm: 50,
      lidHeightMm: 30,
      quantity: 1,
      wastePercent: 0,
      extraCoverSheets: 0,
      printRateToman: 0,
      printMode: 'total',
      serlonRateToman: 0,
      serlonMode: 'total',
      servicesCostToman: 0,
      dieCostToman: 0,
      clicheCostToman: 0,
      foilCostToman: 0,
      accessoriesCostToman: 0,
      shippingCostToman: 0,
      otherCostToman: 0,
      profitPercent: 0,
      taxEnabled: false,
      taxPercent: 0,
      ...overrides,
    },
    C,
    { board, cover },
  );
}

describe('ثابت‌های فرمول', () => {
  it('آزادتر بودن درب ۵، دورریز مقوا ۱۵ و لب‌برگردان روکش ۳۱ میلی‌متر است', () => {
    expect(C.lidClearanceMm).toBe(5);
    expect(C.boardTrimMm).toBe(15);
    expect(C.coverTurnInMm).toBe(31);
  });
});

describe('فرمول ابعاد گسترده (بند ۶ و موارد ۵ تا ۸)', () => {
  const dims = computeExpandedDimensions(BOX, C);

  it('مقوای کفی ۳۱۵×۴۱۵ است', () => {
    expect(dims.board.baseWidthMm).toBe(315);
    expect(dims.board.baseLengthMm).toBe(415);
  });

  it('مقوای درب ۲۸۰×۳۸۰ است', () => {
    expect(dims.board.lidWidthMm).toBe(280);
    expect(dims.board.lidLengthMm).toBe(380);
  });

  it('روکش کفی ۳۳۱×۴۳۱ است', () => {
    expect(dims.cover.baseWidthMm).toBe(331);
    expect(dims.cover.baseLengthMm).toBe(431);
  });

  it('روکش درب ۲۹۶×۳۹۶ است', () => {
    expect(dims.cover.lidWidthMm).toBe(296);
    expect(dims.cover.lidLengthMm).toBe(396);
  });

  it('تغییر ثابت‌ها ابعاد را تغییر می‌دهد', () => {
    const other = computeExpandedDimensions(BOX, { boardTrimMm: 10, lidClearanceMm: 0, coverTurnInMm: 20 });
    expect(other.board.baseWidthMm).toBe(310);
    expect(other.board.lidWidthMm).toBe(270);
    expect(other.cover.baseLengthMm).toBe(420);
  });
});

describe('چیدمان مقوا (بند ۷ و موارد ۹ تا ۱۱ و ۱۴)', () => {
  const dims = computeExpandedDimensions(BOX, C);

  it('ورق ۸۸۰×۱۲۰۰ چهار کفی و چهار درب (۴ دست کامل) می‌دهد', () => {
    const layout = packSheet(
      { w: dims.board.baseWidthMm, h: dims.board.baseLengthMm },
      { w: dims.board.lidWidthMm, h: dims.board.lidLengthMm },
      1200,
      880,
    );
    expect(layout).not.toBeNull();
    expect(layout!.baseCount).toBe(4);
    expect(layout!.lidCount).toBe(4);
    expect(layout!.setsPerSheet).toBe(4);
  });

  it('محدوده مصرف چیدمان نمونه ۸۳۰×۱۱۹۰ میلی‌متر است', () => {
    const layout = packSheet(
      { w: 315, h: 415 },
      { w: 280, h: 380 },
      1200,
      880,
    )!;
    const width = Math.max(...layout.rows.flatMap((r) => r.pieces.map((p) => p.x + p.w)));
    const length = Math.max(...layout.rows.map((r) => r.y + r.height));
    expect(width).toBeCloseTo(1190, 6);
    expect(length).toBeCloseTo(830, 6);
  });

  it('تیراژ ۱، ۴ و ۵ به ترتیب ۱، ۱ و ۲ ورق می‌دهد', () => {
    const plan = (quantity: number) =>
      planBoardCutting({
        board: dims.board,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        quantity,
        wastePercent: 0,
      });
    expect(plan(1).boardSheets).toBe(1);
    expect(plan(4).boardSheets).toBe(1);
    expect(plan(5).boardSheets).toBe(2);
  });

  it('هیچ placement مقوا از مرز ورق بیرون نیست', () => {
    const result = planBoardCutting({
      board: dims.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 10,
      wastePercent: 0,
    });
    for (const layout of result.chosen!.layouts) {
      expect(placementsFit(layout)).toBe(true);
      for (const row of layout.rows) {
        for (const p of row.pieces) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.x + p.w).toBeLessThanOrEqual(layout.sheetWidthMm + 1e-6);
          expect(p.y + p.h).toBeLessThanOrEqual(layout.sheetLengthMm + 1e-6);
        }
      }
    }
  });

  it('چرخش ۹۰ درجه واقعاً بررسی می‌شود', () => {
    // قطعه ۳۵۰×۱۰۰ روی ورق ۳۱۰×۴۰۰: در جهت اصلی از عرض بیرون می‌زند و
    // تنها با چرخش (۱۰۰×۳۵۰) جا می‌شود.
    const layout = packSheet({ w: 350, h: 100 }, { w: 350, h: 100 }, 310, 400);
    expect(layout).not.toBeNull();
    expect(layout!.baseCount).toBeGreaterThanOrEqual(1);
    expect(layout!.lidCount).toBeGreaterThanOrEqual(1);
    const pieces = layout!.rows.flatMap((r) => r.pieces);
    expect(pieces.every((p) => p.rotated)).toBe(true);
    expect(placementsFit(layout!)).toBe(true);

    // و در جهت اصلی (وقتی جا می‌شود) چرخشی لازم نیست
    const straight = packSheet({ w: 300, h: 100 }, { w: 300, h: 100 }, 310, 200)!;
    expect(straight.baseCount).toBe(1);
    expect(straight.rows.flatMap((r) => r.pieces).every((p) => !p.rotated)).toBe(true);
  });

  it('ورق کوچک‌تر از قطعه، خطای فارسی می‌دهد نه crash', () => {
    const result = planBoardCutting({
      board: dims.board,
      sheetWidthMm: 200,
      sheetLengthMm: 200,
      quantity: 1,
      wastePercent: 0,
    });
    expect(result.chosen).toBeNull();
    // پیام فارسی: «... جا نمی‌شود ...» (نیم‌فاصله دارد)
    expect(result.error).toContain('جا نمی');
  });
});

describe('چیدمان روکش (بند ۸ و موارد ۱۲ و ۱۳)', () => {
  const dims = computeExpandedDimensions(BOX, C);

  it('روکش نمونه روی شیت ۵۰۰×۷۰۰ یک دست کامل روی یک شیت می‌دهد', () => {
    const plan = planCoverCutting({
      cover: dims.cover,
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 1,
      wastePercent: 0,
    });
    expect(plan.pattern).toBe('combined');
    expect(plan.setsPerSheet).toBe(1);
    expect(plan.overflow).toBe(false);
    expect(plan.sheetsNeeded).toBe(1);
    expect(plan.error).toBeNull();
  });

  it('هیچ placement روکش از مرز شیت بیرون نیست', () => {
    const plan = planCoverCutting({
      cover: dims.cover,
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 10,
      wastePercent: 0,
    });
    for (const layout of plan.layouts) {
      expect(placementsFit(layout)).toBe(true);
      for (const row of layout.rows) {
        for (const p of row.pieces) {
          expect(p.x + p.w).toBeLessThanOrEqual(500 + 1e-6);
          expect(p.y + p.h).toBeLessThanOrEqual(700 + 1e-6);
        }
      }
    }
  });

  it('حساب ابعاد روکش: عرض ترکیبی ۶۲۷ و ارتفاع لازم ۸۲۷ (نه ۶۲۷)', () => {
    // عرض‌ها: ۳۳۱ + ۲۹۶ = ۶۲۷ → داخل ضلع ۷۰۰ جا می‌شود
    expect(dims.cover.baseWidthMm + dims.cover.lidWidthMm).toBe(627);
    expect(dims.cover.baseWidthMm + dims.cover.lidWidthMm).toBeLessThanOrEqual(700);
    // طول‌ها: ۴۳۱ + ۳۹۶ = ۸۲۷ → در یک ستون ۷۰۰ جا نمی‌شود
    expect(dims.cover.baseLengthMm + dims.cover.lidLengthMm).toBe(827);
    expect(dims.cover.baseLengthMm + dims.cover.lidLengthMm).toBeGreaterThan(700);
    // ارتفاع لازم برای چیدمان کنارهم: max(۴۳۱, ۳۹۶) = ۴۳۱ → داخل ضلع ۵۰۰
    expect(Math.max(dims.cover.baseLengthMm, dims.cover.lidLengthMm)).toBe(431);
    expect(Math.max(dims.cover.baseLengthMm, dims.cover.lidLengthMm)).toBeLessThanOrEqual(500);
  });

  it('شیت ۷۰۰×۵۰۰ هر دو قطعه را در یک دست کامل کنار هم می‌گذارد', () => {
    const plan = planCoverCutting({
      cover: dims.cover,
      sheetWidthMm: 700,
      sheetLengthMm: 500,
      quantity: 1,
      wastePercent: 0,
    });
    expect(plan.pattern).toBe('combined');
    expect(plan.setsPerSheet).toBe(1);
    expect(plan.overflow).toBe(false);
    expect(placementsFit(plan.layout!)).toBe(true);
  });

  it('شیت کوچک‌تر از قطعه روکش → overflow و پیام فارسی', () => {
    const plan = planCoverCutting({
      cover: dims.cover,
      sheetWidthMm: 300,
      sheetLengthMm: 300,
      quantity: 1,
      wastePercent: 0,
    });
    expect(plan.overflow).toBe(true);
    expect(plan.error).toContain('جا نمی‌شود');
  });

  it('ضایعات صفر تعداد شیت پایه را تغییر نمی‌دهد', () => {
    const base = planCoverCutting({ cover: dims.cover, sheetWidthMm: 500, sheetLengthMm: 700, quantity: 10, wastePercent: 0 });
    expect(base.sheetsNeeded).toBe(10);
  });

  it('ضایعات درصدی رو به بالا اعمال می‌شود', () => {
    const plan = planCoverCutting({ cover: dims.cover, sheetWidthMm: 500, sheetLengthMm: 700, quantity: 10, wastePercent: 5 });
    // ۱۰ شیت پایه × ۱٫۰۵ = ۱۰٫۵ → ۱۱
    expect(plan.baseSheetsNeeded).toBe(10);
    expect(plan.sheetsNeeded).toBe(11);
  });
});

describe('قیمت‌گذاری (بند ۹ و موارد ۱۷ تا ۲۲)', () => {
  it('قیمت مقوا از وزن و نرخ کیلویی درست است', () => {
    expect(boardSheetPrice(50000, 3)).toBe(150000);
    expect(boardSheetPrice('50000', '3')).toBe(150000);
  });

  it('هزینه مقوا = تعداد ورق کامل × قیمت هر ورق', () => {
    const p = computePricing({
      boardSheetPriceToman: 150000,
      boardSheets: 2,
      coverSheetPriceToman: 12000,
      coverSheets: 5,
      print: { amount: 0, mode: 'total' },
      profitPercent: 0,
      taxEnabled: false,
      taxPercent: 0,
      quantity: 10,
    });
    expect(p.boardCostToman).toBe(300000);
    expect(p.coverCostToman).toBe(60000);
    expect(p.baseCostToman).toBe(360000);
  });

  it('چاپ در حالت «هر شیت» و «کل سفارش» درست است', () => {
    const perSheet = computePricing({
      boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 10,
      print: { amount: 2000, mode: 'per-sheet' }, profitPercent: 0, taxEnabled: false, taxPercent: 0, quantity: 10,
    });
    expect(perSheet.printCostToman).toBe(20000);

    const total = computePricing({
      boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 10,
      print: { amount: 2000, mode: 'total' }, profitPercent: 0, taxEnabled: false, taxPercent: 0, quantity: 10,
    });
    expect(total.printCostToman).toBe(2000);
  });

  it('سلفون مستقل از چاپ، هر دو حالت را دارد', () => {
    const p = computePricing({
      boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 4,
      print: { amount: 1000, mode: 'per-sheet' },
      serlon: { amount: 500, mode: 'per-sheet' },
      profitPercent: 0, taxEnabled: false, taxPercent: 0, quantity: 4,
    });
    expect(p.printCostToman).toBe(4000);
    expect(p.serlonCostToman).toBe(2000);
    expect(p.baseCostToman).toBe(6000);
  });

  it('سایر هزینه‌ها جداگانه و همه به‌صورت مبلغ کل محاسبه می‌شوند', () => {
    const p = computePricing({
      boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 0,
      print: { amount: 0, mode: 'total' },
      servicesCostToman: 100, dieCostToman: 200, clicheCostToman: 300, foilCostToman: 400,
      accessoriesCostToman: 500, shippingCostToman: 600, otherCostToman: 700,
      profitPercent: 0, taxEnabled: false, taxPercent: 0, quantity: 1,
    });
    expect(p.servicesCostToman).toBe(100);
    expect(p.dieCostToman).toBe(200);
    expect(p.clicheCostToman).toBe(300);
    expect(p.foilCostToman).toBe(400);
    expect(p.accessoriesCostToman).toBe(500);
    expect(p.shippingCostToman).toBe(600);
    expect(p.otherCostToman).toBe(700);
    expect(p.baseCostToman).toBe(2800);
  });

  it('ترتیب سود و مالیات صحیح است (مالیات روی مبلغ پس از سود)', () => {
    const p = computePricing({
      boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 0,
      print: { amount: 0, mode: 'total' }, servicesCostToman: 1000,
      profitPercent: 10, taxEnabled: true, taxPercent: 9, quantity: 1,
    });
    expect(p.baseCostToman).toBe(1000);
    expect(p.profitToman).toBeCloseTo(100, 6);
    expect(p.afterProfitToman).toBeCloseTo(1100, 6);
    expect(p.taxToman).toBeCloseTo(99, 6);
    expect(p.finalTotalToman).toBeCloseTo(1199, 6);
  });

  it('گردکردن اجباری روی سود/مالیات/واحد وجود ندارد', () => {
    // ۱۰۰۰ × ۱٫۵٪ = ۱۵ دقیق؛ با ۳ عدد قیمت واحد ۵٫۰۵ تومان نمی‌شود ۵
    const p = computePricing({
      boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 0,
      print: { amount: 0, mode: 'total' }, servicesCostToman: 1000,
      profitPercent: '1.5', taxEnabled: true, taxPercent: '0.25', quantity: 3,
    });
    expect(p.profitToman).toBeCloseTo(15, 6);
    expect(p.taxToman).toBeCloseTo(2.5375, 6);
    expect(p.finalTotalToman).toBeCloseTo(1017.5375, 6);
    expect(p.unitPriceToman).toBeCloseTo(339.179166, 5);
    expect(Number.isInteger(p.finalTotalToman)).toBe(false);
  });

  it('پول بدون خطای ممیز شناور جمع می‌شود', () => {
    const a = computePricing({
      boardSheetPriceToman: '0.1', boardSheets: 1, coverSheetPriceToman: '0.2', coverSheets: 1,
      print: { amount: 0, mode: 'total' }, profitPercent: 0, taxEnabled: false, taxPercent: 0, quantity: 1,
    });
    expect(a.baseCostToman).toBeCloseTo(0.3, 9);
    expect(toMicro('0.1') + toMicro('0.2')).toBe(toMicro('0.3'));
    expect(fromMicro(percentOf(toMicro(1000), 10))).toBeCloseTo(100, 9);
  });
});

describe('خط لوله کامل', () => {
  it('نمونه ۲۰۰×۳۰۰×۵۰×۳۰ با ضایعات صفر و بدون سود/مالیات', () => {
    const result = quote({ quantity: 1000 });
    expect(result.ok).toBe(true);
    expect(result.dimensions.board.baseWidthMm).toBe(315);
    expect(result.quantities.boardSheets).toBe(250);
    expect(result.quantities.coverSheets).toBe(1000);
    // ۲۵۰ ورق × ۱۵۰٬۰۰۰ + ۱۰۰۰ شیت × ۱۲٬۰۰۰
    expect(result.pricing.boardCostToman).toBe(37_500_000);
    expect(result.pricing.coverCostToman).toBe(12_000_000);
    expect(result.totals.finalTotalToman).toBe(49_500_000);
    expect(result.totals.unitPriceToman).toBe(49_500);
  });

  it('هزینه‌های جانبی و سود/مالیات روی مبلغ نهایی اثر می‌گذارند', () => {
    const plain = quote({ quantity: 10 });
    const rich = quote({ quantity: 10, servicesCostToman: 1_000_000, profitPercent: 10, taxEnabled: true, taxPercent: 9 });
    expect(rich.totals.finalTotalToman).toBeGreaterThan(plain.totals.finalTotalToman);
  });

  it('۲۵۰ محاسبه پشت‌سرهم بدون وابستگی به شبکه/تاریخ پایدار است', () => {
    const first = quote({ quantity: 7 }).totals.finalTotalToman;
    for (let i = 0; i < 250; i += 1) {
      expect(quote({ quantity: 7 }).totals.finalTotalToman).toBe(first);
    }
  });
});
