import type { AppSettings } from '../../shared/types';
import type { QuoteInput } from '../../shared/api-types';
import type { QuotePricingOverrides } from '../../shared/types';

export interface QuoteFormState {
  customerId: string;
  widthMm: number | '';
  lengthMm: number | '';
  baseHeightMm: number | '';
  lidHeightMm: number | '';
  quantity: number | '';
  boardRateId: string;
  lidBoardRateId: string;
  coverRateId: string;
  wastePercent: number | '';
  extraCoverSheets: number | '';
  fourColorPrintEnabled: boolean;
  uvEnabled: boolean;
  uvAreaWidthCm: number | '';
  uvAreaHeightCm: number | '';
  uvFilmCostToman: number | '';
  servicesCostToman: number | '';
  printCostToman: number | '';
  accessoriesCostToman: number | '';
  otherCostToman: number | '';
  discountToman: number | '';
  profitPercent: number | '';
  taxEnabled: boolean;
  taxPercent: number | '';
  manualCostsConfirmed: boolean;
  internalNote: string;
  customerNote: string;
  // مقادیر قیمت‌گذاریِ همین استعلام؛ خالی یعنی پیش‌فرض تنظیمات/نرخ انتخابی.
  ovBoardTrimMm: number | '';
  ovLidClearanceMm: number | '';
  ovCoverTurnInMm: number | '';
  ovBoardWastePercent: number | '';
  ovCoverWastePercent: number | '';
  ovCoverPaperGsm: number | '';
  ovCoverPaperPricePerGramToman: number | '';
  ovCellophanePricePerCm2Toman: number | '';
  ovFourColorZincPricePerPlateToman: number | '';
  ovFourColorPrintRatePerBoxToman: number | '';
  ovUvPricePerBoxToman: number | '';
  ovUvStencilCostToman: number | '';
  ovMoldCostToman: number | '';
  ovBaseBoardSheetWidthMm: number | '';
  ovBaseBoardSheetLengthMm: number | '';
  ovBaseBoardPricePerKgToman: number | '';
  ovBaseBoardSheetWeightKg: number | '';
  ovBaseBoardThicknessMm: number | '';
  ovLidBoardSheetWidthMm: number | '';
  ovLidBoardSheetLengthMm: number | '';
  ovLidBoardPricePerKgToman: number | '';
  ovLidBoardSheetWeightKg: number | '';
  ovLidBoardThicknessMm: number | '';
  ovCoverSheetWidthMm: number | '';
  ovCoverSheetLengthMm: number | '';
  ovCoverPricePerSheetToman: number | '';
}

export function emptyQuoteForm(settings: AppSettings | null): QuoteFormState {
  return {
    customerId: '',
    widthMm: '',
    lengthMm: '',
    baseHeightMm: '',
    lidHeightMm: '',
    quantity: '',
    boardRateId: '',
    lidBoardRateId: '',
    coverRateId: '',
    wastePercent: 0,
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
    profitPercent: settings ? settings.defaultProfitPercent : 0,
    taxEnabled: false,
    taxPercent: settings ? settings.defaultTaxPercent : 0,
    manualCostsConfirmed: false,
    internalNote: '',
    customerNote: '',
    ovBoardTrimMm: settings ? settings.boardTrimMm : '',
    ovLidClearanceMm: settings ? settings.lidClearanceMm : '',
    ovCoverTurnInMm: settings ? settings.coverTurnInMm : '',
    ovBoardWastePercent: '',
    ovCoverWastePercent: '',
    ovCoverPaperGsm: settings && settings.coverPaperGsm > 0 ? settings.coverPaperGsm : '',
    ovCoverPaperPricePerGramToman: settings && settings.coverPaperPricePerGramToman > 0 ? settings.coverPaperPricePerGramToman : '',
    ovCellophanePricePerCm2Toman: settings && settings.cellophanePricePerCm2Toman > 0 ? settings.cellophanePricePerCm2Toman : '',
    ovFourColorZincPricePerPlateToman: settings && settings.fourColorZincPricePerPlateToman > 0 ? settings.fourColorZincPricePerPlateToman : '',
    ovFourColorPrintRatePerBoxToman: '',
    ovUvPricePerBoxToman: settings && settings.uvPricePerBoxToman > 0 ? settings.uvPricePerBoxToman : '',
    ovUvStencilCostToman: settings && settings.uvStencilCostToman > 0 ? settings.uvStencilCostToman : '',
    ovMoldCostToman: '',
    ovBaseBoardSheetWidthMm: '',
    ovBaseBoardSheetLengthMm: '',
    ovBaseBoardPricePerKgToman: '',
    ovBaseBoardSheetWeightKg: '',
    ovBaseBoardThicknessMm: '',
    ovLidBoardSheetWidthMm: '',
    ovLidBoardSheetLengthMm: '',
    ovLidBoardPricePerKgToman: '',
    ovLidBoardSheetWeightKg: '',
    ovLidBoardThicknessMm: '',
    ovCoverSheetWidthMm: '',
    ovCoverSheetLengthMm: '',
    ovCoverPricePerSheetToman: '',
  };
}

export function formFromQuoteInput(input: QuoteInput): QuoteFormState {
  return {
    customerId: input.customerId,
    widthMm: input.widthMm,
    lengthMm: input.lengthMm,
    baseHeightMm: input.baseHeightMm,
    lidHeightMm: input.lidHeightMm,
    quantity: input.quantity,
    boardRateId: input.boardRateId,
    lidBoardRateId: input.lidBoardRateId ?? input.boardRateId,
    coverRateId: input.coverRateId,
    wastePercent: input.wastePercent,
    extraCoverSheets: input.extraCoverSheets,
    fourColorPrintEnabled: input.fourColorPrintEnabled,
    uvEnabled: input.uvEnabled,
    uvAreaWidthCm: input.uvAreaWidthCm,
    uvAreaHeightCm: input.uvAreaHeightCm,
    uvFilmCostToman: input.uvFilmCostToman,
    servicesCostToman: input.servicesCostToman,
    printCostToman: input.printCostToman,
    accessoriesCostToman: input.accessoriesCostToman,
    otherCostToman: input.otherCostToman,
    discountToman: input.discountToman,
    profitPercent: input.profitPercent,
    taxEnabled: input.taxEnabled,
    taxPercent: input.taxPercent,
    manualCostsConfirmed: input.manualCostsConfirmed,
    internalNote: input.internalNote ?? '',
    customerNote: input.customerNote ?? '',
    ovBoardTrimMm: input.pricingOverrides?.boardTrimMm ?? '',
    ovLidClearanceMm: input.pricingOverrides?.lidClearanceMm ?? '',
    ovCoverTurnInMm: input.pricingOverrides?.coverTurnInMm ?? '',
    ovBoardWastePercent: input.pricingOverrides?.boardWastePercent ?? '',
    ovCoverWastePercent: input.pricingOverrides?.coverWastePercent ?? '',
    ovCoverPaperGsm: input.pricingOverrides?.coverPaperGsm ?? '',
    ovCoverPaperPricePerGramToman: input.pricingOverrides?.coverPaperPricePerGramToman ?? '',
    ovCellophanePricePerCm2Toman: input.pricingOverrides?.cellophanePricePerCm2Toman ?? '',
    ovFourColorZincPricePerPlateToman: input.pricingOverrides?.fourColorZincPricePerPlateToman ?? '',
    ovFourColorPrintRatePerBoxToman: input.pricingOverrides?.fourColorPrintRatePerBoxToman ?? '',
    ovUvPricePerBoxToman: input.pricingOverrides?.uvPricePerBoxToman ?? '',
    ovUvStencilCostToman: input.pricingOverrides?.uvStencilCostToman ?? '',
    ovMoldCostToman: input.pricingOverrides?.moldCostToman ?? '',
    ovBaseBoardSheetWidthMm: input.pricingOverrides?.baseBoard?.sheetWidthMm ?? '',
    ovBaseBoardSheetLengthMm: input.pricingOverrides?.baseBoard?.sheetLengthMm ?? '',
    ovBaseBoardPricePerKgToman: input.pricingOverrides?.baseBoard?.pricePerKgToman ?? '',
    ovBaseBoardSheetWeightKg: input.pricingOverrides?.baseBoard?.sheetWeightKg ?? '',
    ovBaseBoardThicknessMm: input.pricingOverrides?.baseBoard?.thicknessMm ?? '',
    ovLidBoardSheetWidthMm: input.pricingOverrides?.lidBoard?.sheetWidthMm ?? '',
    ovLidBoardSheetLengthMm: input.pricingOverrides?.lidBoard?.sheetLengthMm ?? '',
    ovLidBoardPricePerKgToman: input.pricingOverrides?.lidBoard?.pricePerKgToman ?? '',
    ovLidBoardSheetWeightKg: input.pricingOverrides?.lidBoard?.sheetWeightKg ?? '',
    ovLidBoardThicknessMm: input.pricingOverrides?.lidBoard?.thicknessMm ?? '',
    ovCoverSheetWidthMm: input.pricingOverrides?.cover?.sheetWidthMm ?? '',
    ovCoverSheetLengthMm: input.pricingOverrides?.cover?.sheetLengthMm ?? '',
    ovCoverPricePerSheetToman: input.pricingOverrides?.cover?.pricePerSheetToman ?? '',
  };
}

function buildPricingOverrides(form: QuoteFormState): QuotePricingOverrides | null {
  const out: QuotePricingOverrides = {};
  const put = (key: keyof QuotePricingOverrides, value: number | '') => {
    if (value !== '') out[key] = value;
  };
  put('boardTrimMm', form.ovBoardTrimMm);
  put('lidClearanceMm', form.ovLidClearanceMm);
  put('coverTurnInMm', form.ovCoverTurnInMm);
  put('boardWastePercent', form.ovBoardWastePercent);
  put('coverWastePercent', form.ovCoverWastePercent);
  put('coverPaperGsm', form.ovCoverPaperGsm);
  put('coverPaperPricePerGramToman', form.ovCoverPaperPricePerGramToman);
  put('cellophanePricePerCm2Toman', form.ovCellophanePricePerCm2Toman);
  put('fourColorZincPricePerPlateToman', form.ovFourColorZincPricePerPlateToman);
  put('fourColorPrintRatePerBoxToman', form.ovFourColorPrintRatePerBoxToman);
  put('uvPricePerBoxToman', form.ovUvPricePerBoxToman);
  put('uvStencilCostToman', form.ovUvStencilCostToman);
  put('moldCostToman', form.ovMoldCostToman);
  const baseBoard: Record<string, number> = {};
  if (form.ovBaseBoardSheetWidthMm !== '') baseBoard.sheetWidthMm = form.ovBaseBoardSheetWidthMm;
  if (form.ovBaseBoardSheetLengthMm !== '') baseBoard.sheetLengthMm = form.ovBaseBoardSheetLengthMm;
  if (form.ovBaseBoardPricePerKgToman !== '') baseBoard.pricePerKgToman = form.ovBaseBoardPricePerKgToman;
  if (form.ovBaseBoardSheetWeightKg !== '') baseBoard.sheetWeightKg = form.ovBaseBoardSheetWeightKg;
  if (form.ovBaseBoardThicknessMm !== '') baseBoard.thicknessMm = form.ovBaseBoardThicknessMm;
  if (Object.keys(baseBoard).length > 0) out.baseBoard = baseBoard as QuotePricingOverrides['baseBoard'];
  const lidBoard: Record<string, number> = {};
  if (form.ovLidBoardSheetWidthMm !== '') lidBoard.sheetWidthMm = form.ovLidBoardSheetWidthMm;
  if (form.ovLidBoardSheetLengthMm !== '') lidBoard.sheetLengthMm = form.ovLidBoardSheetLengthMm;
  if (form.ovLidBoardPricePerKgToman !== '') lidBoard.pricePerKgToman = form.ovLidBoardPricePerKgToman;
  if (form.ovLidBoardSheetWeightKg !== '') lidBoard.sheetWeightKg = form.ovLidBoardSheetWeightKg;
  if (form.ovLidBoardThicknessMm !== '') lidBoard.thicknessMm = form.ovLidBoardThicknessMm;
  if (Object.keys(lidBoard).length > 0) out.lidBoard = lidBoard as QuotePricingOverrides['lidBoard'];
  const cover: Record<string, number> = {};
  if (form.ovCoverSheetWidthMm !== '') cover.sheetWidthMm = form.ovCoverSheetWidthMm;
  if (form.ovCoverSheetLengthMm !== '') cover.sheetLengthMm = form.ovCoverSheetLengthMm;
  if (form.ovCoverPricePerSheetToman !== '') cover.pricePerSheetToman = form.ovCoverPricePerSheetToman;
  if (Object.keys(cover).length > 0) out.cover = cover as QuotePricingOverrides['cover'];
  return Object.keys(out).length > 0 ? out : null;
}

function num(value: number | ''): number {
  return value === '' ? 0 : value;
}

export function toApiQuoteInput(form: QuoteFormState): QuoteInput {
  return {
    customerId: form.customerId,
    widthMm: num(form.widthMm),
    lengthMm: num(form.lengthMm),
    baseHeightMm: num(form.baseHeightMm),
    lidHeightMm: num(form.lidHeightMm),
    quantity: num(form.quantity),
    boardRateId: form.boardRateId,
    lidBoardRateId: form.lidBoardRateId,
    coverRateId: form.coverRateId,
    wastePercent: 0, // مقدار نمایش/ذخیره؛ Worker از override همین استعلام یا پلکان تنظیمات تعیین می‌کند.
    pricingOverrides: buildPricingOverrides(form),
    extraCoverSheets: num(form.extraCoverSheets),
    fourColorPrintEnabled: form.fourColorPrintEnabled,
    uvEnabled: form.uvEnabled,
    uvAreaWidthCm: num(form.uvAreaWidthCm),
    uvAreaHeightCm: num(form.uvAreaHeightCm),
    uvFilmCostToman: num(form.uvFilmCostToman),
    servicesCostToman: num(form.servicesCostToman),
    printCostToman: num(form.printCostToman),
    accessoriesCostToman: num(form.accessoriesCostToman),
    otherCostToman: num(form.otherCostToman),
    discountToman: num(form.discountToman),
    profitPercent: num(form.profitPercent),
    taxEnabled: form.taxEnabled,
    taxPercent: num(form.taxPercent),
    manualCostsConfirmed: form.manualCostsConfirmed,
    internalNote: form.internalNote.trim() || null,
    customerNote: form.customerNote.trim() || null,
  };
}
