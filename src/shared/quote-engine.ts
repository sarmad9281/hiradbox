/**
 * موتور محاسبه استعلام جعبه دوتکه.
 * این تابع در Worker (مرجع معتبر) و در Frontend (فقط پیش‌نمایش) استفاده می‌شود.
 */
import {
  boardSheetPrice,
  ceilSafe,
  computeExpandedDimensions,
  computePricing,
  planBoardCutting,
  planCoverCutting,
  toRial,
  type BoardPlan,
  type BoardPlanResult,
  type CoverPlan,
  type CoverDimensions,
  type ExpandedDimensions,
  type FormulaConstants,
  type PartDimensions,
  type PricingBreakdown,
} from './pricing';

export interface QuoteEngineBoardRate {
  id: string;
  title: string;
  thicknessMm: number;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerKgToman: number;
  sheetWeightKg: number;
}

export interface QuoteEngineCoverRate {
  id: string;
  title: string;
  kind: string;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerSheetToman: number;
}

export interface QuoteEngineInput {
  widthMm: number;
  lengthMm: number;
  baseHeightMm: number;
  lidHeightMm: number;
  quantity: number;
  wastePercent: number;
  extraCoverSheets: number;
  servicesCostToman: number;
  printCostToman: number;
  accessoriesCostToman: number;
  otherCostToman: number;
  discountToman: number;
  profitPercent: number;
  taxEnabled: boolean;
  taxPercent: number;
}

export interface QuoteEngineMaterials {
  board: QuoteEngineBoardRate;
  cover: QuoteEngineCoverRate;
}

export interface QuoteEngineResult {
  ok: boolean;
  errors: string[];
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
  };
  pricing: PricingBreakdown;
  totals: {
    finalTotalToman: number;
    finalTotalRial: number;
    unitPriceToman: number;
    unitPriceRial: number;
  };
  chosenBoardPlan: BoardPlan | null;
  warnings: string[];
}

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
    wastePercent: input.wastePercent,
  });

  const coverPlan = planCoverCutting({
    cover: dimensions.cover,
    sheetWidthMm: materials.cover.sheetWidthMm,
    sheetLengthMm: materials.cover.sheetLengthMm,
    quantity: input.quantity,
  });

  if (boardPlan.error) errors.push(boardPlan.error);
  if (coverPlan.error) errors.push(coverPlan.error);

  const boardSheets = boardPlan.boardSheets;
  const coverSheets = coverPlan.error
    ? 0
    : ceilSafe(input.quantity / Math.max(1, coverPlan.setsPerSheet)) + Math.max(0, Math.trunc(input.extraCoverSheets));

  const boardPricePerSheetToman = boardSheetPrice(materials.board.pricePerKgToman, materials.board.sheetWeightKg);
  const coverPricePerSheetToman = materials.cover.pricePerSheetToman;

  const pricing = computePricing({
    boardPricePerSheetToman,
    boardSheets,
    coverPricePerSheetToman,
    coverSheets,
    servicesCostToman: input.servicesCostToman,
    printCostToman: input.printCostToman,
    accessoriesCostToman: input.accessoriesCostToman,
    otherCostToman: input.otherCostToman,
    discountToman: input.discountToman,
    profitPercent: input.profitPercent,
    taxEnabled: input.taxEnabled,
    taxPercent: input.taxPercent,
  });

  if (boardPlan.chosen && boardPlan.chosen.basePerSheet !== boardPlan.chosen.lidPerSheet) {
    warnings.push(
      `در چیدمان مقوا تعداد کفی و درب در هر ورق برابر نیست؛ ورق‌های اضافی برای جبران اختلاف در نظر گرفته شده است.`,
    );
  }
  if (input.quantity > 0 && coverPlan.setsPerSheet > 1) {
    const wastedCapacity = coverPlan.setsPerSheet - (input.quantity % coverPlan.setsPerSheet || coverPlan.setsPerSheet);
    if (wastedCapacity > 0 && wastedCapacity < coverPlan.setsPerSheet - 1) {
      warnings.push('تیراژ مضرب بازده شیت روکش نیست؛ ظرفیت باقی‌مانده آخرین شیت استفاده نمی‌شود.');
    }
  }

  const finalTotalToman = errors.length > 0 ? 0 : pricing.finalTotalToman;

  return {
    ok: errors.length === 0,
    errors,
    dimensions,
    boardPlan,
    coverPlan,
    quantities: {
      quantity: input.quantity,
      wastePercent: input.wastePercent,
      piecesWithWaste: boardPlan.setsWithWaste,
      boardSheets,
      coverSheets,
      extraCoverSheets: Math.max(0, Math.trunc(input.extraCoverSheets)),
      coverPieces: input.quantity * 2,
    },
    pricing,
    totals: {
      finalTotalToman,
      finalTotalRial: toRial(finalTotalToman),
      unitPriceToman: input.quantity > 0 ? Math.round(finalTotalToman / input.quantity) : 0,
      unitPriceRial: input.quantity > 0 ? toRial(Math.round(finalTotalToman / input.quantity)) : 0,
    },
    chosenBoardPlan: boardPlan.chosen,
    warnings,
  };
}

export type { BoardPlan, BoardPlanResult, CoverPlan, ExpandedDimensions, PartDimensions, CoverDimensions, PricingBreakdown };
