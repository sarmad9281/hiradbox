/**
 * انواع داده نسخه آفلاین.
 *
 * اصل حاکم: هیچ داده‌ای از محاسبه، مشتری یا نتیجه در دستگاه ذخیره نمی‌شود.
 * فقط تنظیمات مدیریتی (نرخ‌ها، مشخصات مقوا/روکش، ثابت‌های فرمول، درصد ضایعات،
 * سود/مالیات، تنظیمات چاپ، اطلاعات مجوز و تنظیمات عمومی) ماندگار است.
 */

export type BoardThickness = 1.5 | 2;

export type CoverKind = 'glossy' | 'fantasy' | 'printed' | 'custom';

export interface BoardRate {
  id: string;
  /** نام قابل نمایش، مثلاً «مقوا ۲ میلی‌متر» */
  title: string;
  thicknessMm: BoardThickness;
  /** ابعاد ورق استاندارد (mm) */
  sheetWidthMm: number;
  sheetLengthMm: number;
  /** قیمت هر کیلوگرم (تومان) */
  pricePerKgToman: number;
  /** وزن یک ورق کامل (کیلوگرم) */
  sheetWeightKg: number;
  active: boolean;
  note: string;
  updatedAt: string;
}

export interface CoverRate {
  id: string;
  title: string;
  kind: CoverKind;
  sheetWidthMm: number;
  sheetLengthMm: number;
  /** قیمت هر شیت (تومان) */
  pricePerSheetToman: number;
  active: boolean;
  note: string;
  updatedAt: string;
}

/** تنظیمات ماندگار برنامه (همه در حافظه محلی دستگاه) */
export interface OfflineSettings {
  /** ثابت‌های فرمول */
  boardTrimMm: number;
  lidClearanceMm: number;
  coverTurnInMm: number;

  /** پیش‌فرض‌های محاسبه */
  defaultWastePercent: number;
  defaultProfitPercent: number;
  defaultTaxPercent: number;

  /** مشخصات مقوا و روکش */
  boardRates: BoardRate[];
  coverRates: CoverRate[];
  /** نرخ پیش‌فرض انتخاب‌شده در فرم */
  defaultBoardRateId: string | null;
  defaultCoverRateId: string | null;

  /** تنظیمات چاپ */
  printShowUnitPrice: boolean;
  printShowDimensions: boolean;
  printShowBreakdown: boolean;
  printFooterNote: string;

  /** اطلاعات مجوز (اختیاری؛ فقط برای نمایش در چاپ) */
  companyName: string;
  companyPhone: string;
  companyAddress: string;
  companyNationalId: string;

  /** تنظیمات عمومی برنامه */
  appTitle: string;
  calculatorNote: string;
  updatedAt: string;
}

/** ورودی یک محاسبه — فقط در حافظه، ذخیره نمی‌شود */
export interface CalculatorForm {
  widthMm: number | '';
  lengthMm: number | '';
  baseHeightMm: number | '';
  lidHeightMm: number | '';
  quantity: number | '';
  boardRateId: string;
  coverRateId: string;
  wastePercent: number | '';
  extraCoverSheets: number | '';
  servicesCostToman: number | '';
  printCostToman: number | '';
  accessoriesCostToman: number | '';
  otherCostToman: number | '';
  discountToman: number | '';
  profitPercent: number | '';
  taxEnabled: boolean;
  taxPercent: number | '';
}

export const DEFAULT_FORM = (settings: OfflineSettings): CalculatorForm => ({
  widthMm: '',
  lengthMm: '',
  baseHeightMm: '',
  lidHeightMm: '',
  quantity: '',
  boardRateId: settings.defaultBoardRateId ?? '',
  coverRateId: settings.defaultCoverRateId ?? '',
  wastePercent: settings.defaultWastePercent,
  extraCoverSheets: 0,
  servicesCostToman: 0,
  printCostToman: 0,
  accessoriesCostToman: 0,
  otherCostToman: 0,
  discountToman: 0,
  profitPercent: settings.defaultProfitPercent,
  taxEnabled: settings.defaultTaxPercent > 0,
  taxPercent: settings.defaultTaxPercent,
});
