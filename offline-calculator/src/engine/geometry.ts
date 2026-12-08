/**
 * هندسه جعبه دوتکه معمولی.
 *
 * فرمول تأییدشده (سند §۶):
 *   مقوای کفی: عرض = W + ۲×Hbase + B ، طول = L + ۲×Hbase + B
 *   مقوای درب: عرض = W + C + ۲×Hlid + B ، طول = L + C + ۲×Hlid + B
 *   روکش کفی:  عرض = W + ۲×Hbase + R
 *   روکش درب:  عرض = W + C + ۲×Hlid + R
 */
export const DEFAULT_FORMULA_CONSTANTS = {
  /** B — دورریز مقوا (mm) */
  boardTrimMm: 15,
  /** C — آزادتر بودن درب (mm) */
  lidClearanceMm: 5,
  /** R — لب‌برگردان روکش (mm) */
  coverTurnInMm: 31,
} as const;

export interface FormulaConstants {
  boardTrimMm: number;
  lidClearanceMm: number;
  coverTurnInMm: number;
}

export interface BoxInput {
  widthMm: number;
  lengthMm: number;
  baseHeightMm: number;
  lidHeightMm: number;
}

export interface PartDimensions {
  baseWidthMm: number;
  baseLengthMm: number;
  lidWidthMm: number;
  lidLengthMm: number;
}

export interface ExpandedDimensions {
  board: PartDimensions;
  cover: PartDimensions;
}

/** ابعاد گسترده چهار قطعه؛ خروجی به میلی‌متر صحیح گرد می‌شود (ابعاد برش). */
export function computeExpandedDimensions(input: BoxInput, constants: FormulaConstants): ExpandedDimensions {
  const { widthMm: W, lengthMm: L, baseHeightMm: Hbase, lidHeightMm: Hlid } = input;
  const { boardTrimMm, lidClearanceMm, coverTurnInMm } = constants;

  const lidWidth = W + lidClearanceMm + 2 * Hlid;
  const lidLength = L + lidClearanceMm + 2 * Hlid;

  return {
    board: {
      baseWidthMm: Math.round(W + 2 * Hbase + boardTrimMm),
      baseLengthMm: Math.round(L + 2 * Hbase + boardTrimMm),
      lidWidthMm: Math.round(lidWidth + boardTrimMm),
      lidLengthMm: Math.round(lidLength + boardTrimMm),
    },
    cover: {
      baseWidthMm: Math.round(W + 2 * Hbase + coverTurnInMm),
      baseLengthMm: Math.round(L + 2 * Hbase + coverTurnInMm),
      lidWidthMm: Math.round(lidWidth + coverTurnInMm),
      lidLengthMm: Math.round(lidLength + coverTurnInMm),
    },
  };
}
