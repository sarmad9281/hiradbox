/**
 * انواع مشترک بین Worker و Frontend.
 * این فایل نباید هیچ وابستگی به DOM یا Cloudflare داشته باشد.
 */

import type { PermissionKey } from './permissions';

export type Role = 'admin' | 'staff';

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  /** حساب اصلی: دسترسی کامل و تغییرناپذیر */
  isPrimary: boolean;
  /** مجوزهای ذخیره‌شده (برای حساب اصلی همیشه همه مجوزها) */
  permissions: PermissionKey[];
}

export interface UserRow {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  isPrimary: boolean;
  permissions: PermissionKey[];
  active: number;
  createdAt: string;
  updatedAt: string;
}

export type BoardThickness = 1.5 | 2;

export interface BoardRate {
  id: string;
  title: string;
  thicknessMm: BoardThickness;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerKgToman: number;
  sheetWeightKg: number;
  /** هزینه ساخت قالب ثبت‌شده روی این نرخ (برای مدل همین نرخ)؛ در استعلام خودکار می‌آید */
  moldCostToman: number;
  effectiveFrom: string;
  active: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CoverKind = 'glossy' | 'fantasy' | 'printed' | 'custom';

export interface CoverRate {
  id: string;
  title: string;
  kind: CoverKind;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerSheetToman: number;
  effectiveFrom: string;
  active: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/** سایز شیت روکش ثبت‌شده در بخش نرخ‌ها؛ در هر استعلام انتخاب می‌شود (بدون پیش‌فرض پنهان). */
export interface CoverSheetSize {
  id: string;
  widthMm: number;
  heightMm: number;
  /** قیمت هر شیت مخصوص این سایز؛ null یعنی قیمت نرخ روکش ملاک است */
  pricePerSheetToman: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export type QuoteStatus = 'draft' | 'final' | 'cancelled';

/**
 * مقادیر قیمت‌گذاریِ قابل ویرایش در خودِ استعلام (override هر سفارش).
 * فیلد خالی/حذف‌شده یعنی «از تنظیمات/نرخ انتخابی استفاده شود».
 * تنظیمات سراسری فقط پیش‌فرض اولیهٔ فرم است؛ نرخ‌های مقوا و روکش در بخش نرخ‌ها ثبت می‌شوند.
 */
export interface QuoteBoardOverride {
  sheetWidthMm?: number;
  sheetLengthMm?: number;
  pricePerKgToman?: number;
  sheetWeightKg?: number;
  thicknessMm?: number;
  moldCostToman?: number;
}

export interface QuoteCoverOverride {
  sheetWidthMm?: number;
  sheetLengthMm?: number;
  pricePerSheetToman?: number;
}

export interface QuotePricingOverrides {
  boardTrimMm?: number;
  lidClearanceMm?: number;
  coverTurnInMm?: number;
  boardWastePercent?: number;
  coverWastePercent?: number;
  coverPaperGsm?: number;
  coverPaperPricePerGramToman?: number;
  cellophanePricePerCm2Toman?: number;
  fourColorZincPricePerPlateToman?: number;
  fourColorPrintRatePerBoxToman?: number;
  uvPricePerBoxToman?: number;
  uvStencilCostToman?: number;
  moldCostToman?: number;
  baseBoard?: QuoteBoardOverride | null;
  lidBoard?: QuoteBoardOverride | null;
  cover?: QuoteCoverOverride | null;
}

export interface QuoteListItem {
  id: string;
  number: string;
  status: QuoteStatus;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  quantity: number;
  finalTotalToman: number | null;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
}

export interface QuantityPercentTier {
  minQuantity: number;
  percent: number;
}

export interface QuantityRateTier {
  minQuantity: number;
  /** هزینه چاپ به‌ازای هر جعبه در این بازه تیراژ */
  ratePerBoxToman: number;
}

export interface AppSettings {
  boardTrimMm: number;
  lidClearanceMm: number;
  coverTurnInMm: number;
  /** گرماژ کاغذ گلاسه بر حسب گرم بر مترمربع */
  coverPaperGsm: number;
  /** نرخ کاغذ گلاسه به‌ازای هر گرم */
  coverPaperPricePerGramToman: number;
  /** نرخ سلفون به‌ازای هر سانتی‌مترمربع */
  cellophanePricePerCm2Toman: number;
  /** درصد خرابی/پرت روکش بر اساس تیراژ */
  boardWasteTiers: QuantityPercentTier[];
  /** اجازهٔ چرخاندن قطعات مقوا ۹۰ درجه در الگوریتم چیدمان */
  allowBoardRotation: boolean;
  coverWasteTiers: QuantityPercentTier[];
  /** هزینه یک زینک چاپ چهاررنگ */
  fourColorZincPricePerPlateToman: number;
  /** نرخ چاپ چهاررنگ به‌ازای هر جعبه، بر اساس تیراژ */
  fourColorPrintTiers: QuantityRateTier[];
  /** نرخ UV به‌ازای هر جعبه */
  uvPricePerBoxToman: number;
  uvMinimumQuantity: number;
  /** هزینه شابلون UV برای هر سفارش */
  uvStencilCostToman: number;
  defaultProfitPercent: number;
  defaultTaxPercent: number;
  quoteValidityDays: number;
  companyName: string;
  companyPhone: string;
  companyAddress: string;
  companyNationalId: string;
  companyNote: string;
  invoiceDetailEnabled: boolean;
  invoiceShowBoard: boolean;
  invoiceShowCoverPaper: boolean;
  invoiceShowCellophane: boolean;
  invoiceShowCoverWaste: boolean;
  invoiceShowServices: boolean;
  invoiceShowFourColorPrint: boolean;
  invoiceShowZinc: boolean;
  invoiceShowUvProduction: boolean;
  invoiceShowUvStencil: boolean;
  invoiceShowUvFilm: boolean;
  invoiceShowManualPrint: boolean;
  invoiceShowMold: boolean;
  invoiceShowAccessories: boolean;
  invoiceShowOther: boolean;
  invoiceShowProfit: boolean;
  invoiceShowDiscount: boolean;
  invoiceShowTax: boolean;
  /** پکیج ۱ ـ پایه (استعلام قیمت)؛ زیربنای همه پکیج‌ها و همیشه فعال */
  packageBaseEnabled: boolean;
  /** پکیج ۲ ـ مشتری (پرونده و سابقه) */
  packageCustomerEnabled: boolean;
  /** پکیج ۳ ـ فاکتور (خروجی چاپی) */
  packageInvoiceEnabled: boolean;
  /** پکیج ۴ ـ کسب‌وکار (ترکیبی)؛ فقط با فعال بودن ۱ تا ۳ */
  packageBusinessEnabled: boolean;
  /** پکیج ۵ ـ کارگاهی (حرفه‌ای)؛ روی پکیج ترکیبی سوار می‌شود */
  packageProfessionalEnabled: boolean;
  /** جمله بالای بخش «راه‌های ارتباطی» در پایین صفحه اول عمومی (مثل خط کپی‌رایت؛ فقط مالک ویرایش می‌کند) */
  contactFooterText: string;
  /** متن معرفی بالای بخش تماس در پایین صفحه اول عمومی */
  landingIntroText: string;
  /** متن گزینه سازنده زیر جمله کپی‌رایت (مثل «ساخته شده توسط SARMAD»)؛ فقط مالک ویرایش می‌کند و خالی یعنی پنهان شود */
  makerCreditText: string;
  /** راه‌های ارتباطی سازنده سایت (تلگرام، واتساپ، اینستاگرام، وب‌سایت)؛ با کلیک روی متن سازنده در پایین صفحه اول نمایش داده می‌شوند */
  makerTelegramUrl: string;
  makerWhatsappUrl: string;
  makerInstagramUrl: string;
  makerWebsiteUrl: string;
  /** آدرس مجموعه برای نمایش در پایین صفحه اول */
  contactAddress: string;
  /** شماره‌های تماس برای نمایش در پایین صفحه اول (خالی یعنی نمایش داده نشود) */
  contactPhone1: string;
  contactPhone2: string;
  contactPhone3: string;
  /** لینک واتساپ برای صفحه اول عمومی؛ خالی یعنی نمایش داده نشود */
  contactWhatsappUrl: string;
  /** لینک اینستاگرام */
  contactInstagramUrl: string;
  /** لینک تلگرام */
  contactTelegramUrl: string;
  /** لینک وب‌سایت */
  contactWebsiteUrl: string;
  updatedAt: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * داده داشبورد، مجوزمحور.
 * هر فیلد عددی که کاربر مجوز حوزه‌اش را ندارد `null` است (نه صفر ساختگی)،
 * و `recentQuotes` بدون `view_quotes` همیشه آرایه خالی است.
 */
export interface DashboardSummary {
  todayQuotes: number | null;
  monthQuotes: number | null;
  totalCustomers: number | null;
  activeBoardRates: number | null;
  activeCoverRates: number | null;
  recentQuotes: QuoteListItem[];
  warnings: string[];
}
