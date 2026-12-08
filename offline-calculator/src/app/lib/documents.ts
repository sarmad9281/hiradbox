/**
 * دو خروجی چاپی مستقل (سند §۱۱).
 *
 *  - پیش‌فاکتور مشتری: فقط داده‌هایی که مشتری باید ببیند.
 *  - تحلیل کارگاه: همه داده‌های داخلی (ابعاد گسترده، شیت‌بندی، نرخ‌ها، ریز هزینه‌ها).
 *
 * این دو ساختار عمداً جدا هستند تا هیچ‌وقت داده داخلی از مسیر اشتباه به دست
 * مشتری نرسد. ترکیب هر دو از یک منبع (`CalculationOutcome`) ساخته می‌شود.
 */
import type { CalculationOutcomeLike } from './document-types';
import type { CalculatorForm, OfflineSettings } from './types';
import { formatJalaliDateTime } from '../../engine/jalali';

function num(value: number | ''): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export interface InvoiceDocument {
  kind: 'invoice';
  title: string;
  companyName: string;
  companyPhone: string;
  companyAddress: string;
  companyNationalId: string;
  customerName: string;
  dateLabel: string;
  boxType: string;
  widthMm: number;
  lengthMm: number;
  baseHeightMm: number;
  lidHeightMm: number;
  quantity: number;
  unitPriceToman: number;
  totalToman: number;
  totalRial: number;
  showUnitPrice: boolean;
  notes: string;
  footerNote: string;
}

export interface WorkshopDocument {
  kind: 'workshop';
  title: string;
  dateLabel: string;
  customerName: string;
  boxType: string;
  inputs: {
    widthMm: number;
    lengthMm: number;
    baseHeightMm: number;
    lidHeightMm: number;
    quantity: number;
    wastePercent: number;
    profitPercent: number;
    taxEnabled: boolean;
    taxPercent: number;
  };
  formula: { boardTrimMm: number; lidClearanceMm: number; coverTurnInMm: number };
  dimensions: {
    board: { baseWidthMm: number; baseLengthMm: number; lidWidthMm: number; lidLengthMm: number };
    cover: { baseWidthMm: number; baseLengthMm: number; lidWidthMm: number; lidLengthMm: number };
  };
  boardPerSheet: { base: number; lid: number; sets: number } | null;
  coverPerSheet: { base: number; lid: number; sets: number } | null;
  boardSheets: number;
  coverSheets: number;
  boardWeightKg: number;
  layoutWastePercent: number;
  rates: {
    board: { title: string; sheetWidthMm: number; sheetLengthMm: number; sheetWeightKg: number; pricePerKgToman: number; pricePerSheetToman: number };
    cover: { title: string; sheetWidthMm: number; sheetLengthMm: number; pricePerSheetToman: number };
  };
  pricing: {
    boardCostToman: number;
    coverCostToman: number;
    printCostToman: number;
    serlonCostToman: number;
    servicesCostToman: number;
    dieCostToman: number;
    clicheCostToman: number;
    foilCostToman: number;
    accessoriesCostToman: number;
    shippingCostToman: number;
    otherCostToman: number;
    baseCostToman: number;
  };
  profitToman: number;
  taxToman: number;
  finalTotalToman: number;
  unitPriceToman: number;
}

/**
 * پیش‌فاکتور مشتری.
 *
 * فقط: نام مشتری، تاریخ، نوع جعبه، ابعاد داخلی، تعداد، قیمت هر عدد، مبلغ کل،
 * توضیحات. هیچ نرخ مواد، وزن، تعداد ورق/شیت، فرمول، پرت، سود یا مالیات.
 */
export function buildInvoice({
  form,
  outcome,
  settings,
  now = new Date(),
}: {
  form: CalculatorForm;
  outcome: CalculationOutcomeLike;
  settings: OfflineSettings;
  now?: Date;
}): InvoiceDocument {
  const result = outcome.result;
  return {
    kind: 'invoice',
    title: 'پیش‌فاکتور',
    companyName: settings.company.name,
    companyPhone: settings.company.phone,
    companyAddress: settings.company.address,
    companyNationalId: settings.company.nationalId,
    customerName: form.customerName.trim(),
    dateLabel: formatJalaliDateTime(now.toISOString()),
    boxType: 'جعبه دوتکه معمولی',
    widthMm: num(form.widthMm),
    lengthMm: num(form.lengthMm),
    baseHeightMm: num(form.baseHeightMm),
    lidHeightMm: num(form.lidHeightMm),
    quantity: num(form.quantity),
    unitPriceToman: result?.totals.unitPriceToman ?? 0,
    totalToman: result?.totals.finalTotalToman ?? 0,
    totalRial: result?.totals.finalTotalRial ?? 0,
    showUnitPrice: settings.print.showUnitPrice,
    notes: form.notes.trim(),
    footerNote: settings.print.footerNote,
  };
}

/** تحلیل کارگاه: همه داده‌های محاسبه و شیت‌بندی برای استفاده داخلی. */
export function buildWorkshopAnalysis({
  form,
  outcome,
  settings,
  now = new Date(),
}: {
  form: CalculatorForm;
  outcome: CalculationOutcomeLike;
  settings: OfflineSettings;
  now?: Date;
}): WorkshopDocument | null {
  const result = outcome.result;
  if (!result) return null;

  const board = settings.boardRates.find((rate) => rate.id === form.boardRateId) ?? settings.boardRates[0];
  const cover = settings.coverRates.find((rate) => rate.id === form.coverRateId) ?? settings.coverRates[0];
  if (!board || !cover) return null;

  const chosen = result.chosenBoardPlan;
  return {
    kind: 'workshop',
    title: 'تحلیل کارگاه',
    dateLabel: formatJalaliDateTime(now.toISOString()),
    customerName: form.customerName.trim(),
    boxType: 'جعبه دوتکه معمولی',
    inputs: {
      widthMm: num(form.widthMm),
      lengthMm: num(form.lengthMm),
      baseHeightMm: num(form.baseHeightMm),
      lidHeightMm: num(form.lidHeightMm),
      quantity: num(form.quantity),
      wastePercent: num(form.wastePercent),
      profitPercent: num(form.profitPercent),
      taxEnabled: form.taxEnabled,
      taxPercent: num(form.taxPercent),
    },
    formula: { ...settings.formula },
    dimensions: {
      board: { ...result.dimensions.board },
      cover: { ...result.dimensions.cover },
    },
    boardPerSheet: chosen ? { base: chosen.basePerSheet, lid: chosen.lidPerSheet, sets: chosen.setsPerSheet } : null,
    coverPerSheet: result.coverPlan.setsPerSheet > 0
      ? { base: result.coverPlan.basePerSheet, lid: result.coverPlan.lidPerSheet, sets: result.coverPlan.setsPerSheet }
      : null,
    boardSheets: result.quantities.boardSheets,
    coverSheets: result.quantities.coverSheets,
    boardWeightKg: result.quantities.boardWeightKg,
    layoutWastePercent: chosen?.wastePercent ?? 0,
    rates: {
      board: {
        title: board.title,
        sheetWidthMm: board.sheetWidthMm,
        sheetLengthMm: board.sheetLengthMm,
        sheetWeightKg: board.sheetWeightKg,
        pricePerKgToman: board.pricePerKgToman,
        pricePerSheetToman: result.pricing.boardCostToman / Math.max(1, result.quantities.boardSheets),
      },
      cover: {
        title: cover.title,
        sheetWidthMm: cover.sheetWidthMm,
        sheetLengthMm: cover.sheetLengthMm,
        pricePerSheetToman: cover.pricePerSheetToman,
      },
    },
    pricing: {
      boardCostToman: result.pricing.boardCostToman,
      coverCostToman: result.pricing.coverCostToman,
      printCostToman: result.pricing.printCostToman,
      serlonCostToman: result.pricing.serlonCostToman,
      servicesCostToman: result.pricing.servicesCostToman,
      dieCostToman: result.pricing.dieCostToman,
      clicheCostToman: result.pricing.clicheCostToman,
      foilCostToman: result.pricing.foilCostToman,
      accessoriesCostToman: result.pricing.accessoriesCostToman,
      shippingCostToman: result.pricing.shippingCostToman,
      otherCostToman: result.pricing.otherCostToman,
      baseCostToman: result.pricing.baseCostToman,
    },
    profitToman: result.pricing.profitToman,
    taxToman: result.pricing.taxToman,
    finalTotalToman: result.pricing.finalTotalToman,
    unitPriceToman: result.totals.unitPriceToman,
  };
}
