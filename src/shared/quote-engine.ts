/**
 * موتور محاسبه استعلام جعبه دوتکه.
 * این تابع در Worker (مرجع معتبر) و در Frontend (فقط پیش‌نمایش) استفاده می‌شود.
 */
import {
  boardSheetPrice,
  computeExpandedDimensions,
  computePricing,
  layoutSinglePiece,
  planBoardCutting,
  planCoverCutting,
  tierForQuantity,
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
import type { AppSettings, QuantityPercentTier, QuantityRateTier, QuotePricingOverrides } from './types';

export type QuoteEnginePricingSettings = Pick<
  AppSettings,
  | 'coverPaperGsm'
  | 'coverPaperPricePerGramToman'
  | 'cellophanePricePerCm2Toman'
  | 'coverWasteTiers'
  | 'fourColorZincPricePerPlateToman'
  | 'fourColorPrintTiers'
  | 'uvPricePerBoxToman'
  | 'uvMinimumQuantity'
  | 'uvStencilCostToman'
> & Partial<Pick<AppSettings, 'boardWasteTiers' | 'allowBoardRotation'>>;

export interface QuoteEngineBoardRate {
  id: string;
  title: string;
  thicknessMm: number;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerKgToman: number;
  sheetWeightKg: number;
  moldCostToman?: number;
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
  extraCoverSheets: number;
  fourColorPrintEnabled: boolean;
  uvEnabled: boolean;
  uvAreaWidthCm: number;
  uvAreaHeightCm: number;
  uvFilmCostToman: number;
  servicesCostToman: number;
  /** هزینه چاپ/سلفون اضافی که خارج از نرخ‌های خودکار وارد می‌شود */
  printCostToman: number;
  accessoriesCostToman: number;
  otherCostToman: number;
  discountToman: number;
  profitPercent: number;
  taxEnabled: boolean;
  taxPercent: number;
  /** مقادیر قیمت‌گذاریِ همین استعلام؛ خالی یعنی پیش‌فرض تنظیمات/نرخ. */
  pricingOverrides?: QuotePricingOverrides | null;
}

export interface QuoteEngineMaterials {
  /** نرخ قدیمی؛ تا زمان مهاجرت API به دو انتخاب برای سازگاری نگه داشته می‌شود. */
  board: QuoteEngineBoardRate;
  baseBoard?: QuoteEngineBoardRate;
  lidBoard?: QuoteEngineBoardRate;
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
    boardWastePercent: number;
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

export interface GlossyCoverSheetCosts {
  paperCostToman: number;
  cellophaneCostToman: number;
}

/** قیمت پایه کاغذ گلاسه و سلفون برای یک شیت؛ خروجی عمداً اعشاری می‌ماند تا گردکردن در جمع سفارش انجام شود. */
export function calculateGlossyCoverSheetCosts(
  sheetWidthMm: number,
  sheetLengthMm: number,
  settings: Pick<
    QuoteEnginePricingSettings,
    'coverPaperGsm' | 'coverPaperPricePerGramToman' | 'cellophanePricePerCm2Toman'
  >,
): GlossyCoverSheetCosts {
  const areaM2 = (sheetWidthMm / 1000) * (sheetLengthMm / 1000);
  const areaCm2 = (sheetWidthMm / 10) * (sheetLengthMm / 10);
  return {
    paperCostToman: areaM2 * settings.coverPaperGsm * settings.coverPaperPricePerGramToman,
    cellophaneCostToman: areaCm2 * settings.cellophanePricePerCm2Toman,
  };
}

export function wastePercentForQuantity(quantity: number, tiers: readonly QuantityPercentTier[]): number {
  return tierForQuantity(quantity, tiers)?.percent ?? 0;
}

function printRateForQuantity(quantity: number, tiers: readonly QuantityRateTier[]): QuantityRateTier | null {
  return tierForQuantity(quantity, tiers);
}


export interface EffectiveQuotePricing {
  constants: FormulaConstants;
  materials: QuoteEngineMaterials;
  settings: QuoteEnginePricingSettings;
}

function pickDefined<T extends object>(base: T, over: Partial<T> | null | undefined): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  if (over) {
    for (const [key, value] of Object.entries(over as Record<string, unknown>)) {
      if (value !== undefined && value !== null) out[key] = value;
    }
  }
  return out as T;
}

/**
 * مقادیر مؤثر محاسبه: overrideهای استعلام روی ثابت‌های فرمول، نرخ‌های مواد و
 * تنظیمات قیمت‌گذاری سراسری سوار می‌شوند. تنظیمات فقط پیش‌فرض است؛ اگر
 * استعلام مقداری را تغییر داده باشد همان مقدار (و snapshot نهایی) ملاک است.
 */
export function resolveEffectivePricing(
  overrides: QuotePricingOverrides | null | undefined,
  constants: FormulaConstants,
  materials: QuoteEngineMaterials,
  settings: QuoteEnginePricingSettings,
): EffectiveQuotePricing {
  const ov: QuotePricingOverrides = overrides ?? {};
  const baseBoard = pickDefined(materials.baseBoard ?? materials.board, ov.baseBoard);
  const lidBoard = pickDefined(materials.lidBoard ?? materials.board, ov.lidBoard);
  const cover = pickDefined(materials.cover, ov.cover);
  return {
    constants: {
      boardTrimMm: ov.boardTrimMm ?? constants.boardTrimMm,
      lidClearanceMm: ov.lidClearanceMm ?? constants.lidClearanceMm,
      coverTurnInMm: ov.coverTurnInMm ?? constants.coverTurnInMm,
    },
    materials: { board: baseBoard, baseBoard, lidBoard, cover },
    settings: {
      ...settings,
      coverPaperGsm: ov.coverPaperGsm ?? settings.coverPaperGsm,
      coverPaperPricePerGramToman: ov.coverPaperPricePerGramToman ?? settings.coverPaperPricePerGramToman,
      cellophanePricePerCm2Toman: ov.cellophanePricePerCm2Toman ?? settings.cellophanePricePerCm2Toman,
      fourColorZincPricePerPlateToman: ov.fourColorZincPricePerPlateToman ?? settings.fourColorZincPricePerPlateToman,
      fourColorPrintTiers:
        ov.fourColorPrintRatePerBoxToman !== undefined
          ? [{ minQuantity: 1, ratePerBoxToman: ov.fourColorPrintRatePerBoxToman }]
          : settings.fourColorPrintTiers,
      uvPricePerBoxToman: ov.uvPricePerBoxToman ?? settings.uvPricePerBoxToman,
      uvStencilCostToman: ov.uvStencilCostToman ?? settings.uvStencilCostToman,
    },
  };
}

export function computeQuote(
  input: QuoteEngineInput,
  constants: FormulaConstants,
  materials: QuoteEngineMaterials,
  settings: QuoteEnginePricingSettings,
): QuoteEngineResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const effective = resolveEffectivePricing(input.pricingOverrides, constants, materials, settings);
  const effConstants = effective.constants;
  const effMaterials = effective.materials;
  const effSettings = effective.settings;
  const wastePercent = input.pricingOverrides?.coverWastePercent ?? wastePercentForQuantity(input.quantity, effSettings.coverWasteTiers);
  const boardWastePercent = input.pricingOverrides?.boardWastePercent ?? wastePercentForQuantity(input.quantity, effSettings.boardWasteTiers ?? effSettings.coverWasteTiers);

  const dimensions = computeExpandedDimensions(
    {
      widthMm: input.widthMm,
      lengthMm: input.lengthMm,
      baseHeightMm: input.baseHeightMm,
      lidHeightMm: input.lidHeightMm,
    },
    effConstants,
  );

  const baseBoard = effMaterials.baseBoard ?? effMaterials.board;
  const lidBoard = effMaterials.lidBoard ?? effMaterials.board;
  let boardPlan: BoardPlanResult;
  let baseSheetsNeeded: number;
  let lidSheetsNeeded: number;
  const sameBoardRate =
    baseBoard.id === lidBoard.id &&
    baseBoard.sheetWidthMm === lidBoard.sheetWidthMm &&
    baseBoard.sheetLengthMm === lidBoard.sheetLengthMm &&
    baseBoard.pricePerKgToman === lidBoard.pricePerKgToman &&
    baseBoard.sheetWeightKg === lidBoard.sheetWeightKg;
  if (sameBoardRate) {
    boardPlan = planBoardCutting({
      board: dimensions.board,
      sheetWidthMm: baseBoard.sheetWidthMm,
      sheetLengthMm: baseBoard.sheetLengthMm,
      quantity: input.quantity,
      wastePercent: boardWastePercent,
      allowRotation: effSettings.allowBoardRotation ?? true,
    });
    baseSheetsNeeded = boardPlan.chosen?.baseSheetsNeeded ?? boardPlan.boardSheets;
    lidSheetsNeeded = boardPlan.chosen?.lidSheetsNeeded ?? boardPlan.boardSheets;
  } else {
    const baseLayout = layoutSinglePiece(
      { w: dimensions.board.baseWidthMm, h: dimensions.board.baseLengthMm },
      baseBoard.sheetWidthMm,
      baseBoard.sheetLengthMm,
      'base',
      effSettings.allowBoardRotation ?? true,
    );
    const lidLayout = layoutSinglePiece(
      { w: dimensions.board.lidWidthMm, h: dimensions.board.lidLengthMm },
      lidBoard.sheetWidthMm,
      lidBoard.sheetLengthMm,
      'lid',
      effSettings.allowBoardRotation ?? true,
    );
    const setsWithWaste = Math.ceil(input.quantity * (1 + boardWastePercent / 100));
    baseSheetsNeeded = baseLayout ? Math.ceil(setsWithWaste / baseLayout.baseCount) : 0;
    lidSheetsNeeded = lidLayout ? Math.ceil(setsWithWaste / lidLayout.lidCount) : 0;
    const boardSheets = baseSheetsNeeded + lidSheetsNeeded;
    const boardError = !baseLayout || !lidLayout
      ? 'قطعات مقوا روی ورق انتخابی کفی یا در جا نمی‌شوند. اندازه ورق یا ابعاد جعبه را بررسی کنید.'
      : null;
    boardPlan = {
      chosen: boardError ? null : {
        pattern: 'separate-sheets',
        label: 'ورق‌های جداگانه کفی و در',
        basePerSheet: baseLayout!.baseCount,
        lidPerSheet: lidLayout!.lidCount,
        setsPerSheet: Math.min(baseLayout!.baseCount, lidLayout!.lidCount),
        layouts: [baseLayout!, lidLayout!],
        sheetWidthMm: baseBoard.sheetWidthMm,
        sheetLengthMm: baseBoard.sheetLengthMm,
        wastePercent: Math.max(baseLayout!.wastePercent, lidLayout!.wastePercent),
        sheetsNeeded: boardSheets,
        baseSheetsNeeded,
        lidSheetsNeeded,
      },
      alternatives: [],
      setsWithWaste,
      boardSheets,
      error: boardError,
    };
  }
  const boardSheets = boardPlan.boardSheets;

  const coverPlan = planCoverCutting({
    cover: dimensions.cover,
    sheetWidthMm: effMaterials.cover.sheetWidthMm,
    sheetLengthMm: effMaterials.cover.sheetLengthMm,
    quantity: input.quantity,
  });

  if (boardPlan.error) errors.push(boardPlan.error);
  if (coverPlan.error) errors.push(coverPlan.error);

  const coverSheets = coverPlan.error
    ? 0
    : coverPlan.sheetsNeeded + Math.max(0, Math.trunc(input.extraCoverSheets));

  const baseBoardPricePerSheetToman = boardSheetPrice(baseBoard.pricePerKgToman, baseBoard.sheetWeightKg);
  const lidBoardPricePerSheetToman = boardSheetPrice(lidBoard.pricePerKgToman, lidBoard.sheetWeightKg);
  const boardCostToman = Math.round(sameBoardRate
    ? baseBoardPricePerSheetToman * boardSheets
    : baseBoardPricePerSheetToman * baseSheetsNeeded + lidBoardPricePerSheetToman * lidSheetsNeeded);
  const coverSheetBaseCosts =
    effMaterials.cover.kind === 'glossy'
      ? calculateGlossyCoverSheetCosts(
          effMaterials.cover.sheetWidthMm,
          effMaterials.cover.sheetLengthMm,
          effSettings,
        )
      : { paperCostToman: effMaterials.cover.pricePerSheetToman, cellophaneCostToman: 0 };
  const coverPaperCostToman = Math.round(coverSheetBaseCosts.paperCostToman * coverSheets);
  const cellophaneCostToman = Math.round(coverSheetBaseCosts.cellophaneCostToman * coverSheets);
  const coverWasteCostToman = Math.round(
    (coverSheetBaseCosts.paperCostToman + coverSheetBaseCosts.cellophaneCostToman) *
      coverSheets *
      (wastePercent / 100),
  );

  let fourColorPrintCostToman = 0;
  let fourColorZincCostToman = 0;
  if (input.fourColorPrintEnabled) {
    const tier = printRateForQuantity(input.quantity, effSettings.fourColorPrintTiers);
    if (!tier || tier.ratePerBoxToman <= 0) {
      errors.push('نرخ چاپ چهاررنگ برای این تیراژ در تنظیمات ثبت نشده است.');
    } else {
      fourColorPrintCostToman = Math.round(tier.ratePerBoxToman * input.quantity);
    }
    if (effSettings.fourColorZincPricePerPlateToman <= 0) {
      errors.push('نرخ هر زینک چاپ چهاررنگ باید در تنظیمات بیشتر از صفر باشد.');
    } else {
      fourColorZincCostToman = Math.round(effSettings.fourColorZincPricePerPlateToman * 4);
    }
  }

  let uvProductionCostToman = 0;
  let uvStencilCostToman = 0;
  let uvFilmCostToman = 0;
  if (input.uvEnabled) {
    if (input.quantity < effSettings.uvMinimumQuantity) {
      errors.push(`حداقل تیراژ چاپ UV برابر ${effSettings.uvMinimumQuantity} عدد است.`);
    }
    if (effSettings.uvPricePerBoxToman <= 0) {
      errors.push('نرخ چاپ UV به‌ازای هر جعبه باید در تنظیمات بیشتر از صفر باشد.');
    } else {
      uvProductionCostToman = Math.round(effSettings.uvPricePerBoxToman * input.quantity);
    }
    uvStencilCostToman = Math.round(effSettings.uvStencilCostToman);
    uvFilmCostToman = Math.round(input.uvFilmCostToman);
  }

  const moldCostToman = Math.round(input.pricingOverrides?.moldCostToman ?? baseBoard.moldCostToman ?? 0);

  const pricing = computePricing({
    boardPricePerSheetToman: baseBoardPricePerSheetToman,
    boardSheets,
    boardCostToman,
    coverPricePerSheetToman: effMaterials.cover.pricePerSheetToman,
    coverSheets,
    coverPaperCostToman,
    cellophaneCostToman,
    coverWasteCostToman,
    servicesCostToman: input.servicesCostToman,
    printCostToman: input.printCostToman,
    fourColorPrintCostToman,
    fourColorZincCostToman,
    uvProductionCostToman,
    uvStencilCostToman,
    uvFilmCostToman,
    moldCostToman,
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
  if (input.quantity > 0 && coverPlan.pattern === 'combined' && coverPlan.setsPerSheet > 1) {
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
      wastePercent,
      boardWastePercent,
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
