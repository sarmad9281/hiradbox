/**
 * موتور محاسبه استعلام جعبه دوتکه — نسخه آفلاین مستقل (سند §۱۶).
 *
 * این فایل جایگزین کپی بایت‌به‌بایت موتور آنلاین است. تفاوت‌های عمدی:
 *  - چیدمان قطعی روکش (ترکیبی اول، بدون overflow)
 *  - پول دقیق بدون گردکردن اجباری (میکروتومان + BigInt)
 *  - چاپ و سلفون مستقل با دو حالت «هر شیت» و «کل سفارش»
 *  - تخفیف حذف شده، هزینه‌های دستی تفکیک‌شده
 * موتور آنلاین (`src/shared/*`) دست‌نخورده است.
 */
import { computeExpandedDimensions, type ExpandedDimensions, type FormulaConstants, type PartDimensions } from './geometry';
import {
  planBoardCutting,
  planCoverCutting,
  type BoardPlan,
  type BoardPlanResult,
  type CoverPlan,
} from './layout';
import {
  boardSheetPrice,
  computePricing,
  type PricingBreakdown,
  type RateMode,
} from './pricing';

export interface QuoteEngineBoardRate {
  id: string;
  title: string;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerKgToman: number;
  sheetWeightKg: number;
}

export interface QuoteEngineCoverRate {
  id: string;
  title: string;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerSheetToman: number;
}

export interface QuoteEngineMaterials {
  board: QuoteEngineBoardRate;
  cover: QuoteEngineCoverRate;
}

export interface QuoteEngineInput {
  widthMm: number;
  lengthMm: number;
  baseHeightMm: number;
  lidHeightMm: number;
  quantity: number;
  /** درصد ضایعات روکش */
  wastePercent: number;
  extraCoverSheets: number;
  /** چاپ: نرخ + حالت */
  printRateToman: number;
  printMode: RateMode;
  /** سلفون: نرخ + حالت */
  serlonRateToman: number;
  serlonMode: RateMode;
  servicesCostToman: number;
  dieCostToman: number;
  clicheCostToman: number;
  foilCostToman: number;
  accessoriesCostToman: number;
  shippingCostToman: number;
  otherCostToman: number;
  profitPercent: number;
  taxEnabled: boolean;
  taxPercent: number;
}

export interface QuoteEngineResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  dimensions: ExpandedDimensions;
  boardPlan: BoardPlanResult;
  coverPlan: CoverPlan;
  quantities: {
    quantity: number;
    wastePercent: number;
    piecesWithWaste: number;
    boardSheets: number;
    coverSheets: number;
    extraCoverSheets: number;
    coverPieces: number;
    boardWeightKg: number;
  };
  pricing: PricingBreakdown;
  totals: {
    finalTotalToman: number;
    finalTotalRial: number;
    unitPriceToman: number;
    unitPriceRial: number;
  };
  chosenBoardPlan: BoardPlan | null;
}

export function createEmptyQuoteResult(dimensions: ExpandedDimensions, errors: string[]): QuoteEngineResult {
  return {
    ok: false,
    errors,
    warnings: [],
    dimensions,
    boardPlan: { chosen: null, alternatives: [], setsWithWaste: 0, boardSheets: 0, error: errors[0] ?? null },
    coverPlan: {
      sheetWidthMm: 0,
      sheetLengthMm: 0,
      pattern: 'combined',
      setsPerSheet: 0,
      basePerSheet: 0,
      lidPerSheet: 0,
      layout: null,
      layouts: [],
      wastePercent: 100,
      baseSheetsNeeded: 0,
      sheetsNeeded: 0,
      baseSheetsNeededOnly: null,
      lidSheetsNeededOnly: null,
      overflow: true,
      error: errors[0] ?? null,
    },
    quantities: {
      quantity: 0,
      wastePercent: 0,
      piecesWithWaste: 0,
      boardSheets: 0,
      coverSheets: 0,
      extraCoverSheets: 0,
      coverPieces: 0,
      boardWeightKg: 0,
    },
    pricing: computePricing({ boardSheetPriceToman: 0, boardSheets: 0, coverSheetPriceToman: 0, coverSheets: 0, print: { amount: 0, mode: 'total' }, profitPercent: 0, taxEnabled: false, taxPercent: 0, quantity: 0 }),
    totals: { finalTotalToman: 0, finalTotalRial: 0, unitPriceToman: 0, unitPriceRial: 0 },
    chosenBoardPlan: null,
  };
}

/** محاسبه کامل یک استعلام جعبه دوتکه معمولی. */
export function computeQuote(
  input: QuoteEngineInput,
  constants: FormulaConstants,
  materials: QuoteEngineMaterials,
): QuoteEngineResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const dimensions = computeExpandedDimensions(
    {
      widthMm: input.widthMm,
      lengthMm: input.lengthMm,
      baseHeightMm: input.baseHeightMm,
      lidHeightMm: input.lidHeightMm,
    },
    constants,
  );

  const boardPlan = planBoardCutting({
    board: dimensions.board,
    sheetWidthMm: materials.board.sheetWidthMm,
    sheetLengthMm: materials.board.sheetLengthMm,
    quantity: input.quantity,
    wastePercent: 0,
  });

  const coverPlan = planCoverCutting({
    cover: dimensions.cover,
    sheetWidthMm: materials.cover.sheetWidthMm,
    sheetLengthMm: materials.cover.sheetLengthMm,
    quantity: input.quantity,
    wastePercent: input.wastePercent,
  });

  if (boardPlan.error) errors.push(boardPlan.error);
  if (coverPlan.error) errors.push(coverPlan.error);

  const boardSheets = boardPlan.boardSheets;
  const extraCoverSheets = Math.max(0, Math.trunc(input.extraCoverSheets));
  const coverSheets = coverPlan.error ? 0 : coverPlan.sheetsNeeded + extraCoverSheets;

  const boardPricePerSheet = boardSheetPrice(materials.board.pricePerKgToman, materials.board.sheetWeightKg);

  const pricing = computePricing({
    boardSheetPriceToman: boardPricePerSheet,
    boardSheets,
    coverSheetPriceToman: materials.cover.pricePerSheetToman,
    coverSheets,
    print: { amount: input.printRateToman, mode: input.printMode },
    serlon: { amount: input.serlonRateToman, mode: input.serlonMode },
    servicesCostToman: input.servicesCostToman,
    dieCostToman: input.dieCostToman,
    clicheCostToman: input.clicheCostToman,
    foilCostToman: input.foilCostToman,
    accessoriesCostToman: input.accessoriesCostToman,
    shippingCostToman: input.shippingCostToman,
    otherCostToman: input.otherCostToman,
    profitPercent: input.profitPercent,
    taxEnabled: input.taxEnabled,
    taxPercent: input.taxPercent,
    quantity: input.quantity,
  });

  if (boardPlan.chosen && boardPlan.chosen.basePerSheet !== boardPlan.chosen.lidPerSheet) {
    warnings.push('در چیدمان مقوا تعداد کفی و درب در هر ورق برابر نیست؛ تعداد ورق بر مبنای «دست کامل» محاسبه شده است.');
  }

  const finalTotalToman = errors.length > 0 ? 0 : pricing.finalTotalToman;
  const finalTotalRial = errors.length > 0 ? 0 : pricing.finalTotalRial;
  const unitPriceToman = errors.length > 0 ? 0 : pricing.unitPriceToman;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    dimensions,
    boardPlan,
    coverPlan,
    quantities: {
      quantity: input.quantity,
      wastePercent: input.wastePercent,
      piecesWithWaste: boardPlan.setsWithWaste,
      boardSheets,
      coverSheets,
      extraCoverSheets,
      coverPieces: input.quantity * 2,
      boardWeightKg: round3(boardSheets * materials.board.sheetWeightKg),
    },
    pricing,
    totals: {
      finalTotalToman,
      finalTotalRial,
      unitPriceToman,
      unitPriceRial: finalTotalRial === 0 ? 0 : unitPriceToman * 10,
    },
    chosenBoardPlan: boardPlan.chosen,
  };
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export type { BoardPlan, BoardPlanResult, CoverPlan, ExpandedDimensions, PartDimensions, PricingBreakdown, RateMode };
export { computeExpandedDimensions, computePricing, boardSheetPrice };
