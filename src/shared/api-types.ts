import type {
  AppSettings,
  BoardRate,
  CoverRate,
  Customer,
  DashboardSummary,
  Paginated,
  QuoteListItem,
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

export type UserListItem = SessionUser & {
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
  coverRateId: string;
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
  manualCostsConfirmed: boolean;
  internalNote?: string | null;
  customerNote?: string | null;
}

export interface FormulaSnapshot {
  boardTrimMm: number;
  lidClearanceMm: number;
  coverTurnInMm: number;
}

export interface QuotePreviewResponse {
  result: QuoteEngineResult;
  constants: FormulaSnapshot;
  boardRate: BoardRate;
  coverRate: CoverRate;
  settings: AppSettings;
}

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
  coverRate: CoverRate;
  settings: AppSettings;
  /** برای سفارش نهایی: snapshot ثابت؛ برای پیش‌نویس: محاسبه زنده با نرخ‌های فعلی */
  result: QuoteEngineResult;
  isSnapshot: boolean;
}

export type { Paginated, QuoteListItem, DashboardSummary, AppSettings };
