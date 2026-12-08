import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMULA_CONSTANTS,
  boardSheetPrice,
  ceilSafe,
  computeExpandedDimensions,
  toRial,
} from '../src/shared/pricing';

const C = DEFAULT_FORMULA_CONSTANTS;
const input = { widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30 };

describe('ابعاد گسترده جعبه دوتکه', () => {
  it('فرمول مقوای کفی: W + 2×Hbase + BOARD_TRIM', () => {
    const dims = computeExpandedDimensions(input, C);
    expect(dims.board.baseWidthMm).toBe(200 + 2 * 50 + 15); // 315
    expect(dims.board.baseLengthMm).toBe(300 + 2 * 50 + 15); // 415
  });

  it('فرمول مقوای درب: W + LID_CLEARANCE + 2×Hlid + BOARD_TRIM', () => {
    const dims = computeExpandedDimensions(input, C);
    expect(dims.board.lidWidthMm).toBe(200 + 5 + 2 * 30 + 15); // 280
    expect(dims.board.lidLengthMm).toBe(300 + 5 + 2 * 30 + 15); // 380
  });

  it('فرمول روکش کفی: W + 2×Hbase + COVER_TURN_IN', () => {
    const dims = computeExpandedDimensions(input, C);
    expect(dims.cover.baseWidthMm).toBe(200 + 2 * 50 + 31); // 331
    expect(dims.cover.baseLengthMm).toBe(300 + 2 * 50 + 31); // 431
  });

  it('فرمول روکش درب: W + LID_CLEARANCE + 2×Hlid + COVER_TURN_IN', () => {
    const dims = computeExpandedDimensions(input, C);
    expect(dims.cover.lidWidthMm).toBe(200 + 5 + 2 * 30 + 31); // 296
    expect(dims.cover.lidLengthMm).toBe(300 + 5 + 2 * 30 + 31); // 396
  });

  it('مثال مرجع 200×300×50×30 دقیقاً خروجی تأییدشده را می‌دهد', () => {
    const dims = computeExpandedDimensions(input, C);
    expect(dims.board).toEqual({
      baseWidthMm: 315,
      baseLengthMm: 415,
      lidWidthMm: 280,
      lidLengthMm: 380,
    });
    expect(dims.cover).toEqual({
      baseWidthMm: 331,
      baseLengthMm: 431,
      lidWidthMm: 296,
      lidLengthMm: 396,
    });
  });

  it('ثابت‌های فرمول از ورودی خوانده می‌شوند و hardcode نیستند', () => {
    const custom = { boardTrimMm: 10, lidClearanceMm: 3, coverTurnInMm: 20 };
    const dims = computeExpandedDimensions(input, custom);
    expect(dims.board.baseWidthMm).toBe(310);
    expect(dims.board.lidWidthMm).toBe(273);
    expect(dims.cover.baseWidthMm).toBe(320);
    expect(dims.cover.lidWidthMm).toBe(283);
  });

  it('ابعاد اعشاری به نزدیک‌ترین میلی‌متر گرد می‌شوند', () => {
    const dims = computeExpandedDimensions({ ...input, widthMm: 200.4 }, C);
    expect(dims.board.baseWidthMm).toBe(315);
    expect(Number.isInteger(dims.cover.lidLengthMm)).toBe(true);
  });
});

describe('کمک‌تابع‌های محاسبه', () => {
  it('قیمت هر ورق از نرخ کیلویی و وزن ورق', () => {
    expect(boardSheetPrice(50000, 3.2)).toBe(160000);
    expect(boardSheetPrice(43500, 2.75)).toBe(119625);
  });

  it('تبدیل تومان به ریال', () => {
    expect(toRial(1234)).toBe(12340);
    expect(toRial(0)).toBe(0);
  });

  it('گردکردن به بالا با تلورانس ممیز شناور', () => {
    expect(ceilSafe(2)).toBe(2);
    expect(ceilSafe(2.0000000001)).toBe(2);
    expect(ceilSafe(2.1)).toBe(3);
    expect(ceilSafe(0.4)).toBe(1);
  });
});
