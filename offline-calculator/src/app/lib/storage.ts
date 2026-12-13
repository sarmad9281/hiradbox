/**
 * ذخیره‌سازی محلی.
 *
 * دو کلید جدا:
 *  - SETTINGS_KEY: نرخ‌ها و تنظیمات (قابل export/import، بدون مجوز)
 *  - LOCAL_KEY: trial، مجوز، شناسه دستگاه (اصلاً export نمی‌شود)
 *
 * هیچ داده سفارش/مشتری/نتیجه‌ای ذخیره نمی‌شود. همه خواندن‌ها امن‌اند و ورودی
 * خراب باعث crash نمی‌شود.
 */
import { DEFAULT_FORMULA_CONSTANTS } from '../../engine/geometry';
import {
  SETTINGS_SCHEMA_VERSION,
  type BoardRate,
  type CoverRate,
  type LocalState,
  type OfflineSettings,
} from './types';

export const SETTINGS_KEY = 'hiradbox.offline.settings.v1';
export const LOCAL_KEY = 'hiradbox.offline.local.v1';

/** برای سازگاری با کدهای قبلی/تست‌ها */
export const STORAGE_KEY = SETTINGS_KEY;

/**
 * تنظیمات پیش‌فرض نصب تازه:
 *  - فهرست مقوا و روکش خالی
 *  - ضایعات، سود و مالیات صفر
 *  - هیچ قیمت/وزن/نام نمونه‌ای وجود ندارد
 */
export const DEFAULT_SETTINGS: OfflineSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  formula: {
    boardTrimMm: DEFAULT_FORMULA_CONSTANTS.boardTrimMm,
    lidClearanceMm: DEFAULT_FORMULA_CONSTANTS.lidClearanceMm,
    coverTurnInMm: DEFAULT_FORMULA_CONSTANTS.coverTurnInMm,
  },
  defaultWastePercent: 0,
  defaultProfitPercent: 0,
  defaultTaxPercent: 0,
  defaultTaxEnabled: false,
  boardRates: [],
  coverRates: [],
  defaultBoardRateId: null,
  defaultCoverRateId: null,
  print: {
    showUnitPrice: true,
    showDimensions: true,
    showBreakdown: true,
    footerNote: '',
  },
  company: {
    name: '',
    phone: '',
    address: '',
    nationalId: '',
  },
  appTitle: 'محاسبه‌گر هیراد باکس',
  calculatorNote: 'این محاسبه‌گر آفلاین است و اطلاعات محاسبه ذخیره نمی‌شود.',
  updatedAt: new Date(0).toISOString(),
};

function num(value: unknown, fallback: number): number {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function positive(value: unknown): number {
  const parsed = num(value, 0);
  return parsed > 0 ? parsed : 0;
}

function isoString(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : fallback;
}

function parseBoardRate(input: unknown): BoardRate | null {
  if (typeof input !== 'object' || input === null) return null;
  const rate = input as Partial<BoardRate>;
  if (typeof rate.id !== 'string' || rate.id.trim() === '') return null;
  return {
    id: rate.id,
    title: str(rate.title, '').slice(0, 120),
    sheetWidthMm: positive(rate.sheetWidthMm),
    sheetLengthMm: positive(rate.sheetLengthMm),
    thicknessMm: positive(rate.thicknessMm),
    sheetWeightKg: positive(rate.sheetWeightKg),
    pricePerKgToman: positive(rate.pricePerKgToman),
    active: bool(rate.active, true),
    note: str(rate.note, '').slice(0, 500),
    updatedAt: isoString(rate.updatedAt, new Date(0).toISOString()),
  };
}

function parseCoverRate(input: unknown): CoverRate | null {
  if (typeof input !== 'object' || input === null) return null;
  const rate = input as Partial<CoverRate>;
  if (typeof rate.id !== 'string' || rate.id.trim() === '') return null;
  return {
    id: rate.id,
    title: str(rate.title, '').slice(0, 120),
    sheetWidthMm: positive(rate.sheetWidthMm),
    sheetLengthMm: positive(rate.sheetLengthMm),
    pricePerSheetToman: positive(rate.pricePerSheetToman),
    active: bool(rate.active, true),
    note: str(rate.note, '').slice(0, 500),
    updatedAt: isoString(rate.updatedAt, new Date(0).toISOString()),
  };
}

/** خواندن امن تنظیمات؛ هر مقدار ناشناخته/خراب با پیش‌فرض جایگزین می‌شود. */
export function parseSettings(raw: string | null): OfflineSettings {
  if (!raw) return DEFAULT_SETTINGS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof data !== 'object' || data === null) return DEFAULT_SETTINGS;
  return normalizeSettings(data as Record<string, unknown>);
}

function pickRateId(list: { id: string }[], id: unknown): string | null {
  if (typeof id !== 'string') return null;
  return list.some((rate) => rate.id === id) ? id : null;
}

/** نرمال‌سازی یک شیء تنظیمات ناشناخته (هم برای localStorage و هم import). */
export function normalizeSettings(data: Record<string, unknown>): OfflineSettings {
  const formula = (typeof data.formula === 'object' && data.formula !== null ? data.formula : {}) as Record<string, unknown>;

  const boardRates = Array.isArray(data.boardRates)
    ? data.boardRates.map(parseBoardRate).filter((rate): rate is BoardRate => rate !== null)
    : [];
  const coverRates = Array.isArray(data.coverRates)
    ? data.coverRates.map(parseCoverRate).filter((rate): rate is CoverRate => rate !== null)
    : [];

  const print = (typeof data.print === 'object' && data.print !== null ? data.print : {}) as Record<string, unknown>;
  const company = (typeof data.company === 'object' && data.company !== null ? data.company : {}) as Record<string, unknown>;

  const clampPercent = (value: unknown, fallback: number) => Math.min(1000, Math.max(0, num(value, fallback)));

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    formula: {
      boardTrimMm: clampPercent(formula.boardTrimMm, DEFAULT_FORMULA_CONSTANTS.boardTrimMm),
      lidClearanceMm: clampPercent(formula.lidClearanceMm, DEFAULT_FORMULA_CONSTANTS.lidClearanceMm),
      coverTurnInMm: clampPercent(formula.coverTurnInMm, DEFAULT_FORMULA_CONSTANTS.coverTurnInMm),
    },
    defaultWastePercent: clampPercent(data.defaultWastePercent, 0),
    defaultProfitPercent: clampPercent(data.defaultProfitPercent, 0),
    defaultTaxPercent: clampPercent(data.defaultTaxPercent, 0),
    defaultTaxEnabled: bool(data.defaultTaxEnabled, false),
    boardRates,
    coverRates,
    defaultBoardRateId: pickRateId(boardRates, data.defaultBoardRateId),
    defaultCoverRateId: pickRateId(coverRates, data.defaultCoverRateId),
    print: {
      showUnitPrice: bool(print.showUnitPrice, true),
      showDimensions: bool(print.showDimensions, true),
      showBreakdown: bool(print.showBreakdown, true),
      footerNote: str(print.footerNote, '').slice(0, 300),
    },
    company: {
      name: str(company.name, '').slice(0, 120),
      phone: str(company.phone, '').slice(0, 60),
      address: str(company.address, '').slice(0, 300),
      nationalId: str(company.nationalId, '').slice(0, 40),
    },
    appTitle: str(data.appTitle, DEFAULT_SETTINGS.appTitle).slice(0, 80) || DEFAULT_SETTINGS.appTitle,
    calculatorNote: str(data.calculatorNote, DEFAULT_SETTINGS.calculatorNote).slice(0, 300),
    updatedAt: isoString(data.updatedAt, new Date(0).toISOString()),
  };
}

export function loadSettings(storage: Pick<Storage, 'getItem'> = localStorage): OfflineSettings {
  try {
    return parseSettings(storage.getItem(SETTINGS_KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(
  settings: OfflineSettings,
  storage: Pick<Storage, 'setItem'> = localStorage,
): OfflineSettings {
  const next: OfflineSettings = { ...settings, schemaVersion: SETTINGS_SCHEMA_VERSION, updatedAt: new Date().toISOString() };
  storage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

/* -------------------------------------------------------------------------- */
/*                       ورود/خروج تنظیمات (بند ۱۳ سند)                       */
/* -------------------------------------------------------------------------- */

export interface SettingsFile {
  schemaVersion: number;
  exportedAt: string;
  settings: OfflineSettings;
}

/** فیلدهای ممنوعه: فایل تنظیمات هرگز نباید این‌ها را داشته باشد. */
const FORBIDDEN_KEYS = ['license', 'trial', 'deviceId', 'lastSeenAt', 'customer', 'quote', 'result', 'history'];

export function exportSettingsFile(settings: OfflineSettings, now: Date = new Date()): string {
  const payload: SettingsFile = {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    settings,
  };
  return JSON.stringify(payload, null, 2);
}

export type ImportResult =
  | { ok: true; settings: OfflineSettings }
  | { ok: false; error: string };

/**
 * ورود فایل تنظیمات با اعتبارسنجی کامل.
 *
 * - JSON خراب → پیام فارسی، بدون crash
 * - نسخه ناسازگار → رد
 * - وجود کلیدهای مجوز/trial → رد (مجوز از این مسیر منتقل نمی‌شود)
 */
export function importSettingsFile(raw: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'فایل تنظیمات معتبر نیست (JSON خراب است).' };
  }
  if (typeof data !== 'object' || data === null) {
    return { ok: false, error: 'ساختار فایل تنظیمات درست نیست.' };
  }
  const record = data as Record<string, unknown>;

  for (const key of FORBIDDEN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      return { ok: false, error: 'فایل تنظیمات شامل داده مجوز یا اطلاعات محرمانه است و پذیرفته نمی‌شود.' };
    }
  }

  const version = num(record.schemaVersion, NaN);
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'نسخه فایل تنظیمات مشخص نیست.' };
  }
  if (version > SETTINGS_SCHEMA_VERSION) {
    return { ok: false, error: 'نسخه فایل تنظیمات با این برنامه سازگار نیست. برنامه را به‌روزرسانی کنید.' };
  }

  const inner = record.settings;
  if (typeof inner !== 'object' || inner === null) {
    return { ok: false, error: 'فایل تنظیمات بخش «settings» معتبر ندارد.' };
  }
  const innerRecord = inner as Record<string, unknown>;
  for (const key of FORBIDDEN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(innerRecord, key)) {
      return { ok: false, error: 'فایل تنظیمات شامل داده مجوز یا اطلاعات محرمانه است و پذیرفته نمی‌شود.' };
    }
  }

  return { ok: true, settings: normalizeSettings(innerRecord) };
}

/* -------------------------------------------------------------------------- */
/*                              داده محلی دستگاه                              */
/* -------------------------------------------------------------------------- */

export function newInstallationId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  throw new Error('تولید شناسه نصب ممکن نشد (crypto.randomUUID در دسترس نیست).');
}

export function loadLocalState(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage, now: Date = new Date()): LocalState {
  const fresh = (): LocalState => {
    const iso = now.toISOString();
    return {
      schemaVersion: 1,
      installationId: newInstallationId(),
      deviceId: null,
      trial: { startedAt: iso, lastSeenAt: iso, expired: false },
      license: null,
      licenseVerifiedAt: null,
    };
  };

  let raw: string | null = null;
  try {
    raw = storage.getItem(LOCAL_KEY);
  } catch {
    return fresh();
  }
  if (!raw) {
    const state = fresh();
    try {
      storage.setItem(LOCAL_KEY, JSON.stringify(state));
    } catch {
      /* ذخیره‌سازی مسدود — وضعیت در حافظه ادامه می‌یابد */
    }
    return state;
  }
  try {
    const data = JSON.parse(raw) as Partial<LocalState>;
    if (typeof data !== 'object' || data === null) return fresh();
    const iso = now.toISOString();
    const trial = (data.trial ?? {}) as Partial<LocalState['trial']>;
    return {
      schemaVersion: 1,
      installationId: str(data.installationId, '') || newInstallationId(),
      deviceId: typeof data.deviceId === 'string' ? data.deviceId : null,
      trial: {
        startedAt: isoString(trial.startedAt, iso),
        lastSeenAt: isoString(trial.lastSeenAt, iso),
        expired: bool(trial.expired, false),
      },
      license: parseLicense(data.license),
      licenseVerifiedAt: typeof data.licenseVerifiedAt === 'string' ? data.licenseVerifiedAt : null,
    };
  } catch {
    return fresh();
  }
}

function parseLicense(input: unknown): LocalState['license'] {
  if (typeof input !== 'object' || input === null) return null;
  const license = input as Record<string, unknown>;
  if (typeof license.signature !== 'string' || typeof license.deviceId !== 'string') return null;
  return {
    licenseVersion: num(license.licenseVersion, 1),
    licenseId: str(license.licenseId, ''),
    customerName: str(license.customerName, ''),
    deviceId: license.deviceId,
    issuedAt: str(license.issuedAt, ''),
    expiresAt: str(license.expiresAt, ''),
    edition: str(license.edition, 'standard'),
    signature: license.signature,
  };
}

export function saveLocalState(state: LocalState, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(LOCAL_KEY, JSON.stringify(state));
  } catch {
    /* نادیده: نبود ذخیره‌سازی نباید برنامه را بشکند */
  }
}

/* -------------------------------------------------------------------------- */
/*                              کمک‌کننده‌های نرخ                              */
/* -------------------------------------------------------------------------- */

export function isBoardRateComplete(rate: BoardRate): boolean {
  return (
    rate.active &&
    rate.pricePerKgToman > 0 &&
    rate.sheetWeightKg > 0 &&
    rate.sheetWidthMm > 0 &&
    rate.sheetLengthMm > 0
  );
}

export function isCoverRateComplete(rate: CoverRate): boolean {
  return rate.active && rate.pricePerSheetToman > 0 && rate.sheetWidthMm > 0 && rate.sheetLengthMm > 0;
}

/** آیا برنامه حداقل یک مقوا و یک روکش معتبر دارد؟ */
export function hasUsableRates(settings: OfflineSettings): boolean {
  return settings.boardRates.some(isBoardRateComplete) && settings.coverRates.some(isCoverRateComplete);
}

export const NO_RATES_MESSAGE = 'ابتدا مشخصات مقوا و روکش را در پنل مدیریت ثبت کنید.';
