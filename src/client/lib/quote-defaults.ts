import type { AppSettings } from '../../shared/types';
import type { QuoteInput } from '../../shared/api-types';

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
  };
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
    wastePercent: 0, // مقدار نهایی را Worker از پلکان تنظیمات و تیراژ تعیین می‌کند.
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
