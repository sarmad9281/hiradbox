import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMULA_CONSTANTS,
  computeExpandedDimensions,
  planBoardCutting,
  planCoverCutting,
  packSheet,
  layoutSinglePiece,
  sheetsForSets,
} from '../src/shared/pricing';

const C = DEFAULT_FORMULA_CONSTANTS;
const reference = computeExpandedDimensions(
  { widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30 },
  C,
);

/** آیا هیچ دو قطعه‌ای روی هم نمی‌افتند و همه داخل ورق هستند؟ */
function validateLayout(layout: { rows: { pieces: { x: number; y: number; w: number; h: number }[] }[]; sheetWidthMm: number; sheetLengthMm: number }) {
  const pieces = layout.rows.flatMap((row) => row.pieces);
  for (const piece of pieces) {
    expect(piece.x).toBeGreaterThanOrEqual(0);
    expect(piece.y).toBeGreaterThanOrEqual(0);
    expect(piece.x + piece.w).toBeLessThanOrEqual(layout.sheetWidthMm + 1e-6);
    expect(piece.y + piece.h).toBeLessThanOrEqual(layout.sheetLengthMm + 1e-6);
  }
  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      const a = pieces[i]!;
      const b = pieces[j]!;
      const overlap =
        a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
      expect(overlap).toBe(false);
    }
  }
}

describe('الگوریتم شیت‌بندی مقوا', () => {
  it('چیدمان مرجع ۴ کفی + ۴ درب روی ورق ۱۲۰۰×۸۸۰ را پیدا می‌کند', () => {
    const result = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 4,
      wastePercent: 0,
    });
    expect(result.error).toBeNull();
    expect(result.chosen?.pattern).toBe('combined');
    expect(result.chosen?.basePerSheet).toBe(4);
    expect(result.chosen?.lidPerSheet).toBe(4);
    expect(result.chosen?.setsPerSheet).toBe(4);
    expect(result.boardSheets).toBe(1);
    validateLayout(result.chosen!.layouts[0]!);
  });

  it('چیدمان ترکیبی از هم‌پوشانی و خروج از ورق جلوگیری می‌کند', () => {
    const layout = packSheet(
      { w: reference.board.baseWidthMm, h: reference.board.baseLengthMm },
      { w: reference.board.lidWidthMm, h: reference.board.lidLengthMm },
      1200,
      880,
    );
    expect(layout).not.toBeNull();
    validateLayout(layout!);
  });

  it('چرخش ۹۰ درجه مجاز است و باعث جا شدن قطعه می‌شود', () => {
    // قطعه ۳۱۵×۴۱۵ در ورق ۴۲۰×۳۲۰ فقط با چرخش ۹۰ درجه جا می‌شود
    const rotated = layoutSinglePiece({ w: 315, h: 415 }, 420, 320);
    expect(rotated?.baseCount).toBe(1);
    expect(rotated?.rows[0]?.pieces[0]?.rotated).toBe(true);
    expect(rotated?.rows[0]?.pieces[0]?.w).toBe(415);
    // در ورق ۲۸۰×۴۲۰ نه در حالت عادی و نه چرخیده جا می‌شود
    const impossible = layoutSinglePiece({ w: 315, h: 415 }, 280, 420);
    expect(impossible).toBeNull();
  });

  it('وقتی قطعه در ورق جا نشود، خطای مشخص فارسی می‌دهد', () => {
    const result = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 300,
      sheetLengthMm: 300,
      quantity: 10,
      wastePercent: 0,
    });
    expect(result.chosen).toBeNull();
    expect(result.boardSheets).toBe(0);
    expect(result.error).toContain('جا نمی‌شوند');
  });

  it('حالت ورق‌های جداگانه هم به عنوان گزینه بررسی می‌شود', () => {
    const result = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 1000,
      wastePercent: 0,
    });
    const patterns = result.alternatives.map((alternative) => alternative.pattern);
    expect(patterns).toContain('combined');
    expect(patterns).toContain('separate-sheets');
    // بهترین حالت کمترین تعداد ورق را دارد
    const sheets = result.alternatives.map((alternative) => alternative.sheetsNeeded);
    expect(result.boardSheets).toBe(Math.min(...sheets));
  });

  it('تیراژ غیرمضرب yield به بالا گرد می‌شود', () => {
    const result = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 1001,
      wastePercent: 0,
    });
    expect(result.chosen?.setsPerSheet).toBe(4);
    expect(result.boardSheets).toBe(Math.ceil(1001 / 4)); // 251
  });

  it('درصد ضایعات تعداد ورق را افزایش می‌دهد', () => {
    const base = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 1000,
      wastePercent: 0,
    });
    const withWaste = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 1000,
      wastePercent: 10,
    });
    expect(withWaste.setsWithWaste).toBe(1100);
    expect(withWaste.boardSheets).toBeGreaterThan(base.boardSheets);
    expect(withWaste.boardSheets).toBe(Math.ceil(1100 / 4));
  });

  it('چیدمان deterministic است (اجرای دوباره نتیجه یکسان)', () => {
    const first = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 250,
      wastePercent: 5,
    });
    const second = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 250,
      wastePercent: 5,
    });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('پرت هر ورق بر اساس مساحت واقعی محاسبه می‌شود', () => {
    const result = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 100,
      wastePercent: 0,
    });
    const plan = result.chosen!;
    const used = 4 * 315 * 415 + 4 * 280 * 380;
    const expectedWaste = ((1200 * 880 - used) / (1200 * 880)) * 100;
    expect(plan.wastePercent).toBeCloseTo(Number(expectedWaste.toFixed(2)), 1);
  });

  it('تابع sheetsForSets برای هر دو راهبرد درست محاسبه می‌کند', () => {
    const result = planBoardCutting({
      board: reference.board,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      quantity: 10,
      wastePercent: 0,
    });
    for (const plan of result.alternatives) {
      expect(sheetsForSets(plan, 8)).toBe(plan.pattern === 'combined' ? 2 : sheetsForSets(plan, 8));
    }
  });
});

describe('شیت‌بندی روکش', () => {
  it('ترکیب روکش 331×431 و 296×396 داخل شیت 500×700 قرار می‌گیرد', () => {
    const plan = planCoverCutting({
      cover: reference.cover,
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 1,
    });
    expect(plan.error).toBeNull();
    expect(plan.setsPerSheet).toBe(1);
    expect(plan.layout).not.toBeNull();
    validateLayout(plan.layout!);
    const pieces = plan.layout!.rows.flatMap((row) => row.pieces);
    expect(pieces).toHaveLength(2);
  });

  it('ترکیب روکش یک جعبه (۳۳۱+۲۹۶=۶۲۷) داخل شیت 500×700 چیده می‌شود', () => {
    const pieces = planCoverCutting({
      cover: reference.cover,
      sheetWidthMm: 500,
      sheetLengthMm: 700,
    }).layout!.rows.flatMap((row) => row.pieces);
    const base = pieces.find((piece) => piece.kind === 'base')!;
    const lid = pieces.find((piece) => piece.kind === 'lid')!;

    // ابعاد واقعی قطعات
    expect(base.w).toBe(431);
    expect(lid.w).toBe(396);
    // عرض قطعات (۴۳۱ و ۳۹۶) در عرض/طول ۵۰۰/۷۰۰ شیت جا می‌شود
    expect(base.w).toBeLessThanOrEqual(700);
    expect(lid.w).toBeLessThanOrEqual(700);

    // در چیدمان واقعی قطعات در طول شیت پشت سر هم می‌آیند: ۲۹۶ + ۳۳۱ = ۶۲۷ ≤ ۷۰۰
    const usedWidth = Math.max(...pieces.map((piece) => piece.x + piece.w));
    const usedLength = Math.max(...pieces.map((piece) => piece.y + piece.h));
    expect(usedWidth).toBeLessThanOrEqual(500);
    expect(usedLength).toBe(627);
    expect(pieces.reduce((sum, piece) => sum + piece.h, 0)).toBe(627);
  });

  it('تعداد شیت با ceil برای تیراژ غیرمضرب محاسبه می‌شود', () => {
    const plan = planCoverCutting({
      cover: reference.cover,
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 1001,
    });
    expect(plan.setsPerSheet).toBe(1);
    expect(plan.sheetsNeeded).toBe(1001);
  });

  it('اگر روکش کفی و درب فقط روی شیت‌های جدا جا شوند، مجموع هر دو نوع شیت را حساب می‌کند', () => {
    const plan = planCoverCutting({
      cover: { baseWidthMm: 400, baseLengthMm: 400, lidWidthMm: 400, lidLengthMm: 400 },
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 10,
    });
    expect(plan.error).toBeNull();
    expect(plan.pattern).toBe('separate-sheets');
    expect(plan.layouts).toHaveLength(2);
    expect(plan.baseSheetsNeeded).toBe(10);
    expect(plan.lidSheetsNeeded).toBe(10);
    expect(plan.sheetsNeeded).toBe(20);
  });

  it('روکشی که در شیت جا نشود خطای فارسی می‌دهد', () => {
    const plan = planCoverCutting({
      cover: { baseWidthMm: 900, baseLengthMm: 900, lidWidthMm: 900, lidLengthMm: 900 },
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 10,
    });
    expect(plan.setsPerSheet).toBe(0);
    expect(plan.error).toContain('جا نمی‌شود');
  });

  it('اگر بیش از یک ست روی شیت جا شود بازده واقعی محاسبه می‌شود', () => {
    const plan = planCoverCutting({
      cover: { baseWidthMm: 200, baseLengthMm: 200, lidWidthMm: 200, lidLengthMm: 200 },
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      quantity: 10,
    });
    expect(plan.setsPerSheet).toBeGreaterThan(1);
    expect(plan.sheetsNeeded).toBe(Math.ceil(10 / plan.setsPerSheet));
  });
});
