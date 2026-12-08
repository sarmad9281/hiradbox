/**
 * ذخیره‌سازی محلی تنظیمات و نرخ‌ها.
 *
 * - فقط تنظیمات مدیریتی ذخیره می‌شوند (نرخ‌ها، ثابت‌های فرمول، سود/مالیات،
 *   تنظیمات چاپ، اطلاعات مجوز، تنظیمات عمومی).
 * - هیچ محاسبه، مشتری یا نتیجه‌ای ذخیره نمی‌شود.
 * - هیچ درخواست شبکه‌ای وجود ندارد.
 *
 * پیاده‌سازی: روی پلتفرم Tauri از localStorage وب‌ویو استفاده می‌شود که در
 * پوشه داده برنامه در همان دستگاه می‌ماند؛ روی وب (برای پیش‌نمایش/تست) هم
 * همان localStorage مرورگر. هیچ‌کدام داده را جایی ارسال نمی‌کنند.
 */
import type { BoardRate, OfflineSettings } from './types';
import { DEFAULT_FORMULA_CONSTANTS } from '../../engine/pricing';

export const STORAGE_KEY = 'hiradbox.offline.settings.v1';

/**
 * نرخ‌های «شروع» فقط برای بار اول نصب.
 *
 * برنامه آفلاین هیچ نرخی را از بیرون نمی‌گیرد؛ اما دستگاه تازه‌نصب بدون قیمت
 * نمی‌تواند حساب کند. این اعداد صرفاً نقطه شروع هستند، در `DEFAULTS.md` مستند
 * شده‌اند و کاربر باید با نرخ‌های واقعی خودش در پنل مدیریت جایگزین کند.
 */
export const STARTER_RATE_PRICES = {
  boardPricePerKgToman: 950_000,
  coverPricePerSheetToman: 45_000,
} as const;

/** آیا هیچ نرخی در تنظیمات ثبت نشده است؟ (برای نمایش هشدار شروع) */
export function hasStarterRates(settings: OfflineSettings): boolean {
  return (
    settings.boardRates.some((rate) => rate.pricePerKgToman === STARTER_RATE_PRICES.boardPricePerKgToman) ||
    settings.coverRates.some((rate) => rate.pricePerSheetToman === STARTER_RATE_PRICES.coverPricePerSheetToman)
  );
}

export const DEFAULT_SETTINGS: OfflineSettings = {
  boardTrimMm: DEFAULT_FORMULA_CONSTANTS.boardTrimMm,
  lidClearanceMm: DEFAULT_FORMULA_CONSTANTS.lidClearanceMm,
  coverTurnInMm: DEFAULT_FORMULA_CONSTANTS.coverTurnInMm,
  defaultWastePercent: 0,
  defaultProfitPercent: 20,
  defaultTaxPercent: 9,
  boardRates: [
    {
      id: 'board-2mm-default',
      title: 'مقوا ۲ میلی‌متر',
      thicknessMm: 2,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      pricePerKgToman: STARTER_RATE_PRICES.boardPricePerKgToman,
      sheetWeightKg: 3.2,
      active: true,
      note: 'نرخ شروع — با قیمت روز خود جایگزین کنید.',
      updatedAt: new Date(0).toISOString(),
    },
    {
      id: 'board-1.5mm-default',
      title: 'مقوا ۱٫۵ میلی‌متر',
      thicknessMm: 1.5,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      pricePerKgToman: STARTER_RATE_PRICES.boardPricePerKgToman,
      sheetWeightKg: 2.4,
      active: true,
      note: 'نرخ شروع — با قیمت روز خود جایگزین کنید.',
      updatedAt: new Date(0).toISOString(),
    },
  ],
  coverRates: [
    {
      id: 'cover-glossy-default',
      title: 'گلاسه ۵۰×۷۰',
      kind: 'glossy',
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      pricePerSheetToman: STARTER_RATE_PRICES.coverPricePerSheetToman,
      active: true,
      note: 'نرخ شروع — با قیمت روز خود جایگزین کنید.',
      updatedAt: new Date(0).toISOString(),
    },
  ],
  defaultBoardRateId: 'board-2mm-default',
  defaultCoverRateId: 'cover-glossy-default',
  printShowUnitPrice: true,
  printShowDimensions: true,
  printShowBreakdown: true,
  printFooterNote: 'قیمت‌ها تا ۷ روز اعتبار دارد.',
  companyName: 'هیراد باکس',
  companyPhone: '',
  companyAddress: '',
  companyNationalId: '',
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

/** خواندن امن تنظیمات ذخیره‌شده؛ هر مقدار ناشناخته/خراب با پیش‌فرض جایگزین می‌شود. */
export function parseSettings(raw: string | null): OfflineSettings {
  if (!raw) return DEFAULT_SETTINGS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof data !== 'object' || data === null) return DEFAULT_SETTINGS;
  const value = data as Partial<OfflineSettings>;

  const boardRates = Array.isArray(value.boardRates)
    ? value.boardRates
        .filter((rate): rate is typeof DEFAULT_SETTINGS.boardRates[number] => Boolean(rate) && typeof rate.id === 'string')
        .map((rate) => ({
          ...rate,
          thicknessMm: (rate.thicknessMm === 1.5 ? 1.5 : 2) as BoardRate['thicknessMm'],
          sheetWidthMm: num(rate.sheetWidthMm, 1200),
          sheetLengthMm: num(rate.sheetLengthMm, 880),
          pricePerKgToman: num(rate.pricePerKgToman, 0),
          sheetWeightKg: num(rate.sheetWeightKg, 0),
          active: bool(rate.active, true),
          title: str(rate.title, 'مقوا'),
          note: str(rate.note, ''),
          updatedAt: str(rate.updatedAt, new Date(0).toISOString()),
        }))
    : DEFAULT_SETTINGS.boardRates;

  const coverRates = Array.isArray(value.coverRates)
    ? value.coverRates
        .filter((rate): rate is typeof DEFAULT_SETTINGS.coverRates[number] => Boolean(rate) && typeof rate.id === 'string')
        .map((rate) => ({
          ...rate,
          kind: (['glossy', 'fantasy', 'printed', 'custom'] as const).includes(rate.kind) ? rate.kind : 'custom',
          sheetWidthMm: num(rate.sheetWidthMm, 500),
          sheetLengthMm: num(rate.sheetLengthMm, 700),
          pricePerSheetToman: num(rate.pricePerSheetToman, 0),
          active: bool(rate.active, true),
          title: str(rate.title, 'روکش'),
          note: str(rate.note, ''),
          updatedAt: str(rate.updatedAt, new Date(0).toISOString()),
        }))
    : DEFAULT_SETTINGS.coverRates;

  return {
    boardTrimMm: num(value.boardTrimMm, DEFAULT_SETTINGS.boardTrimMm),
    lidClearanceMm: num(value.lidClearanceMm, DEFAULT_SETTINGS.lidClearanceMm),
    coverTurnInMm: num(value.coverTurnInMm, DEFAULT_SETTINGS.coverTurnInMm),
    defaultWastePercent: num(value.defaultWastePercent, DEFAULT_SETTINGS.defaultWastePercent),
    defaultProfitPercent: num(value.defaultProfitPercent, DEFAULT_SETTINGS.defaultProfitPercent),
    defaultTaxPercent: num(value.defaultTaxPercent, DEFAULT_SETTINGS.defaultTaxPercent),
    boardRates,
    coverRates,
    defaultBoardRateId: typeof value.defaultBoardRateId === 'string' ? value.defaultBoardRateId : null,
    defaultCoverRateId: typeof value.defaultCoverRateId === 'string' ? value.defaultCoverRateId : null,
    printShowUnitPrice: bool(value.printShowUnitPrice, DEFAULT_SETTINGS.printShowUnitPrice),
    printShowDimensions: bool(value.printShowDimensions, DEFAULT_SETTINGS.printShowDimensions),
    printShowBreakdown: bool(value.printShowBreakdown, DEFAULT_SETTINGS.printShowBreakdown),
    printFooterNote: str(value.printFooterNote, DEFAULT_SETTINGS.printFooterNote),
    companyName: str(value.companyName, DEFAULT_SETTINGS.companyName),
    companyPhone: str(value.companyPhone, DEFAULT_SETTINGS.companyPhone),
    companyAddress: str(value.companyAddress, DEFAULT_SETTINGS.companyAddress),
    companyNationalId: str(value.companyNationalId, DEFAULT_SETTINGS.companyNationalId),
    appTitle: str(value.appTitle, DEFAULT_SETTINGS.appTitle),
    calculatorNote: str(value.calculatorNote, DEFAULT_SETTINGS.calculatorNote),
    updatedAt: str(value.updatedAt, DEFAULT_SETTINGS.updatedAt),
  };
}

export function loadSettings(storage: Pick<Storage, 'getItem'> = localStorage): OfflineSettings {
  try {
    return parseSettings(storage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(
  settings: OfflineSettings,
  storage: Pick<Storage, 'setItem'> = localStorage,
): OfflineSettings {
  const next: OfflineSettings = { ...settings, updatedAt: new Date().toISOString() };
  storage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
