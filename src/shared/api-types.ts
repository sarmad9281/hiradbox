import type {
  AppSettings,
  BoardRate,
  CoverRate,
  Customer,
  DashboardSummary,
  Paginated,
  QuoteListItem,
  QuotePricingOverrides,
  QuoteStatus,
  Role,
  SessionUser,
} from './types';
import type { QuoteEngineResult } from './quote-engine';

export interface MeResponse {
  user: SessionUser;
  csrfToken: string;
  setupRequired: boolean;
}

export interface SetupStatus {
  setupRequired: boolean;
}

export interface LoginResponse {
  user: SessionUser;
  csrfToken: string;
}

/**
 * ردیف فهرست کاربران.
 * برای مدیری که فقط کارمندها را می‌بیند، `isPrimary` و `permissions` عمداً ارسال نمی‌شوند
 * تا اطلاعات دسترسی مدیران افشا نشود.
 */
export type UserListItem = SessionUser & {
  isPrimary?: boolean;
  permissions?: SessionUser['permissions'];
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export interface CreateUserInput {
  username: string;
  fullName: string;
  password: string;
  role: Role;
}

export interface UpdateUserInput {
  fullName?: string;
  role?: Role;
  active?: boolean;
  password?: string;
}

export interface CustomerInput {
  name: string;
  phone?: string | null;
  address?: string | null;
  note?: string | null;
}

export interface BoardRateInput {
  title: string;
  thicknessMm: number;
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerKgToman: number;
  sheetWeightKg: number;
  effectiveFrom: string;
  active?: boolean;
  note?: string | null;
}

export interface CoverRateInput {
  title: string;
  kind: 'glossy' | 'fantasy' | 'printed' | 'custom';
  sheetWidthMm: number;
  sheetLengthMm: number;
  pricePerSheetToman: number;
  effectiveFrom: string;
  active?: boolean;
  note?: string | null;
}

export interface QuoteInput {
  customerId: string;
  widthMm: number;
  lengthMm: number;
  baseHeightMm: number;
  lidHeightMm: number;
  quantity: number;
  boardRateId: string;
  /** نرخ جداگانه‌ی مقوای در؛ در درخواست‌های قدیمی با نرخ کفی برابر است. */
  lidBoardRateId?: string;
  coverRateId: string;
  /** درصد خرابیِ برگزیده‌شده از پلکان تنظیمات؛ مقدار ورودی کلاینت نادیده گرفته می‌شود. */
  wastePercent: number;
  /** مقادیر قیمت‌گذاریِ همین استعلام؛ خالی یعنی پیش‌فرض تنظیمات/نرخ انتخابی. */
  pricingOverrides?: QuotePricingOverrides | null;
  extraCoverSheets: number;
  fourColorPrintEnabled: boolean;
  uvEnabled: boolean;
  uvAreaWidthCm: number;
  uvAreaHeightCm: number;
  uvFilmCostToman: number;
  servicesCostToman: number;
  printCostToman: number;
  accessoriesCostToman: number;
  otherCostToman: number;
  discountToman: number;
  profitPercent: number;
  taxEnabled: boolean;
  taxPercent: number;
  manualCostsConfirmed: boolean;
  internalNote?: string | null;
  customerNote?: string | null;
}

export interface FormulaSnapshot {
  boardTrimMm: number;
  lidClearanceMm: number;
  coverTurnInMm: number;
}

/**
 * پیش‌نمایش محاسبه (`POST /api/quotes/preview`).
 *
 * عدد نهایی/قیمت واحد، خطاها و اخطارها برای همه مجاز است، ولی داده داخلی
 * (نرخ مقوا و روکش، ثابت‌های فرمول، ریز هزینه، شیت‌بندی، پرت و نقشه چیدمان)
 * فقط با مجوز `view_workshop_analysis` فرستاده می‌شود.
 */
export interface QuotePreviewResponse {
  /** همیشه: وضعیت محاسبه، خطاها/اخطارها و قیمت واحد */
  totals: {
    ok: boolean;
    errors: string[];
    warnings: string[];
    finalTotalToman: number;
    finalTotalRial: number;
    unitPriceToman: number;
    unitPriceRial: number;
  };
  /** فقط با مجوز `view_workshop_analysis` */
  analysis?: QuotePreviewAnalysis | null;
}

/** داده داخلی پیش‌نمایش — فقط برای دارنده مجوز تحلیل کارگاه */
export interface QuotePreviewAnalysis {
  result: QuoteEngineResult;
  constants: FormulaSnapshot;
  boardRate: BoardRate;
  lidBoardRate?: BoardRate;
  coverRate: CoverRate;
  settings: AppSettings;
}

/**
 * پاسخ حداقلی عملیات‌های استعلام (ایجاد، ویرایش، نهایی‌سازی، لغو، کپی).
 * هیچ نرخ، فرمول، ریز هزینه، شیت‌بندی، نقشه، پرت، snapshot یا یادداشت داخلی ندارد.
 */
export interface QuoteMutationResponse {
  quote: {
    id: string;
    number: string;
    status: QuoteStatus;
    finalTotalToman: number | null;
    updatedAt: string;
    revisionOf: string | null;
  };
}

/**
 * پاسخ عمومی استعلام (`GET /api/quotes/:id`) — بدون هیچ داده داخلی.
 * این پاسخ عمداً هیچ نرخ، فرمول، ریز هزینه، تعداد ورق/شیت، نقشه و یادداشت داخلی ندارد.
 */
export interface QuotePublicResponse {
  quote: {
    id: string;
    number: string;
    status: QuoteStatus;
    createdAt: string;
    updatedAt: string;
    finalizedAt: string | null;
    revisionOf: string | null;
    revisionOfNumber: string | null;
    customerNote: string | null;
    finalTotalToman: number | null;
    /** فقط ورودی‌های عمومی (ابعاد جعبه، تیراژ) — نه نرخ‌ها */
    box: {
      widthMm: number;
      lengthMm: number;
      baseHeightMm: number;
      lidHeightMm: number;
      quantity: number;
    };
  };
  customer: Customer;
  createdByName: string;
  finalizedByName: string | null;
  validityDays: number;
}

/** پیش‌فاکتور مشتری (`GET /api/quotes/:id/customer-print`) */
export interface QuoteCustomerPrintResponse {
  quote: QuotePublicResponse['quote'];
  customer: Customer;
  createdByName: string;
  finalizedByName: string | null;
  validityDays: number;
  company: {
    name: string;
    phone: string;
    address: string;
    nationalId: string;
    note: string;
  };
  /** فقط مبلغ نهایی و قیمت واحد؛ بدون تفکیک داخلی */
  totals: {
    finalTotalToman: number;
    unitPriceToman: number;
  };
  /** جزئیات قابل نمایش در پیش‌فاکتور (طبق تنظیمات مدیر)؛ پیش‌فرض خاموش = فقط مبلغ نهایی */
  invoice: {
    detailEnabled: boolean;
    lines: Array<{ key: string; label: string; amountToman: number }>;
    baseCostToman: number;
    profitToman: number;
    discountToman: number;
    taxToman: number;
    showProfit: boolean;
    showDiscount: boolean;
    showTax: boolean;
  };
}

/**
 * برگه تحلیل کارگاه (`GET /api/quotes/:id/workshop-analysis`) — تمام داده داخلی.
 * فقط با مجوز `view_workshop_analysis`.
 */
export interface QuoteWorkshopResponse {
  quote: QuotePublicResponse['quote'] & {
    internalNote: string | null;
    /** ورودی کامل شامل نرخ‌ها، هزینه‌های دستی، سود/مالیات */
    input: QuoteInput;
  };
  customer: Customer;
  createdByName: string;
  finalizedByName: string | null;
  constants: FormulaSnapshot;
  boardRate: BoardRate;
  lidBoardRate?: BoardRate;
  coverRate: CoverRate;
  settings: AppSettings;
  result: QuoteEngineResult;
  isSnapshot: boolean;
}

/**
 * پاسخ کامل داخلی — همان چیزی که پیش از تفکیک وجود داشت.
 * فقط در مسیر محافظت‌شده `GET /api/quotes/:id/workshop-analysis` استفاده می‌شود.
 * پاسخ عملیات‌های استعلام (`QuoteMutationResponse`) عمداً حداقلی است.
 */
export interface QuoteDetailResponse {
  quote: {
    id: string;
    number: string;
    status: QuoteStatus;
    createdAt: string;
    updatedAt: string;
    finalizedAt: string | null;
    revisionOf: string | null;
    revisionOfNumber: string | null;
    customerNote: string | null;
    internalNote: string | null;
    finalTotalToman: number | null;
    input: QuoteInput;
  };
  customer: Customer;
  createdByName: string;
  finalizedByName: string | null;
  constants: FormulaSnapshot;
  boardRate: BoardRate;
  lidBoardRate?: BoardRate;
  coverRate: CoverRate;
  settings: AppSettings;
  /** برای سفارش نهایی: snapshot ثابت؛ برای پیش‌نویس: محاسبه زنده با نرخ‌های فعلی */
  result: QuoteEngineResult;
  isSnapshot: boolean;
}

export type { Paginated, QuoteListItem, DashboardSummary, AppSettings };
