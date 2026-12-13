/**
 * انواع داده نسخه آفلاین.
 *
 * دو سطل جدا:
 *  ۱) OfflineSettings — فقط نرخ‌ها و تنظیمات محاسبه/چاپ/مجموعه (قابل export)
 *  ۲) LocalState — trial، مجوز و شناسه دستگاه (هرگز در export تنظیمات نمی‌آید)
 *
 * هیچ داده سفارش، مشتری یا نتیجه در هیچ‌کدام ذخیره نمی‌شود.
 */
import type { FormulaConstants } from '../../engine/geometry';
import type { RateMode } from '../../engine/pricing';

export const SETTINGS_SCHEMA_VERSION = 1;

export interface BoardRate {
  id: string;
  title: string;
  /** عرض ورق کامل (mm) */
  sheetWidthMm: number;
  /** طول ورق کامل (mm) */
  sheetLengthMm: number;
  /** ضخامت (mm) — هر عدد مثبت مجاز است، محدود به ۱٫۵/۲ نیست */
  thicknessMm: number;
  /** وزن هر ورق (کیلوگرم) — توسط کاربر وارد می‌شود */
  sheetWeightKg: number;
  /** قیمت هر کیلوگرم (تومان) */
  pricePerKgToman: number;
  active: boolean;
  note: string;
  updatedAt: string;
}

export interface CoverRate {
  id: string;
  title: string;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerSheetToman: number;
  active: boolean;
  note: string;
  updatedAt: string;
}

export interface PrintSettings {
  showUnitPrice: boolean;
  showDimensions: boolean;
  showBreakdown: boolean;
  footerNote: string;
}

/** اطلاعات مجموعه — اختیاری و فقط برای نمایش در خروجی چاپ */
export interface CompanyInfo {
  name: string;
  phone: string;
  address: string;
  nationalId: string;
}

/** تنظیمات ماندگار و قابل انتقال (بدون داده مجوز) */
export interface OfflineSettings {
  schemaVersion: number;
  formula: FormulaConstants;
  defaultWastePercent: number;
  defaultProfitPercent: number;
  defaultTaxPercent: number;
  defaultTaxEnabled: boolean;
  boardRates: BoardRate[];
  coverRates: CoverRate[];
  defaultBoardRateId: string | null;
  defaultCoverRateId: string | null;
  print: PrintSettings;
  company: CompanyInfo;
  appTitle: string;
  calculatorNote: string;
  updatedAt: string;
}

export interface TrialState {
  /** زمان شروع trial (ISO) — اولین اجرا */
  startedAt: string;
  /** آخرین زمانی که برنامه دیده شده (برای تشخیص عقب‌بردن ساعت) */
  lastSeenAt: string;
  /** مهمان: آیا trial منقضی شده و قفل شده است */
  expired: boolean;
}

export interface LicenseState {
  licenseVersion: number;
  licenseId: string;
  customerName: string;
  deviceId: string;
  issuedAt: string;
  expiresAt: string;
  edition: string;
  signature: string;
}

/** داده محلی دستگاه: هرگز export نمی‌شود */
export interface LocalState {
  schemaVersion: number;
  /** installation UUID پایدار (fallback وقتی شناسه سخت‌افزاری نیست) */
  installationId: string;
  /** شناسه دستگاه هش‌شده (نمایش/مجوز) */
  deviceId: string | null;
  trial: TrialState;
  license: LicenseState | null;
  /** آخرین مجوز تأییدشده (کش) — اعتبار دوباره هنگام اجرا بررسی می‌شود */
  licenseVerifiedAt: string | null;
}

/** ورودی یک محاسبه — فقط در حافظه، هرگز ذخیره نمی‌شود */
export interface CalculatorForm {
  customerName: string;
  notes: string;
  widthMm: number | '';
  lengthMm: number | '';
  baseHeightMm: number | '';
  lidHeightMm: number | '';
  quantity: number | '';
  boardRateId: string;
  coverRateId: string;
  wastePercent: number | '';
  printRateToman: number | '';
  printMode: RateMode;
  serlonRateToman: number | '';
  serlonMode: RateMode;
  servicesCostToman: number | '';
  dieCostToman: number | '';
  clicheCostToman: number | '';
  foilCostToman: number | '';
  accessoriesCostToman: number | '';
  shippingCostToman: number | '';
  otherCostToman: number | '';
  profitPercent: number | '';
  taxEnabled: boolean;
  taxPercent: number | '';
}

export const DEFAULT_FORM = (settings: OfflineSettings): CalculatorForm => ({
  customerName: '',
  notes: '',
  widthMm: '',
  lengthMm: '',
  baseHeightMm: '',
  lidHeightMm: '',
  quantity: '',
  boardRateId: settings.defaultBoardRateId ?? '',
  coverRateId: settings.defaultCoverRateId ?? '',
  wastePercent: settings.defaultWastePercent,
  printRateToman: 0,
  printMode: 'total',
  serlonRateToman: 0,
  serlonMode: 'total',
  servicesCostToman: 0,
  dieCostToman: 0,
  clicheCostToman: 0,
  foilCostToman: 0,
  accessoriesCostToman: 0,
  shippingCostToman: 0,
  otherCostToman: 0,
  profitPercent: settings.defaultProfitPercent,
  taxEnabled: settings.defaultTaxEnabled,
  taxPercent: settings.defaultTaxPercent,
});
