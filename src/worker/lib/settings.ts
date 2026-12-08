import type { AppSettings } from '../../shared/types';
import { DEFAULT_FORMULA_CONSTANTS } from '../../shared/pricing';

export const SETTING_KEYS = [
  'board_trim_mm',
  'lid_clearance_mm',
  'cover_turn_in_mm',
  'default_profit_percent',
  'default_tax_percent',
  'quote_validity_days',
  'company_name',
  'company_phone',
  'company_address',
  'company_national_id',
  'company_note',
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

export const SETTING_LABELS: Record<SettingKey, string> = {
  board_trim_mm: 'حاشیه برش مقوا (BOARD_TRIM)',
  lid_clearance_mm: 'لقی درب (LID_CLEARANCE)',
  cover_turn_in_mm: 'تا خوردگی روکش (COVER_TURN_IN)',
  default_profit_percent: 'درصد سود پیش‌فرض',
  default_tax_percent: 'درصد مالیات پیش‌فرض',
  quote_validity_days: 'مدت اعتبار پیش‌فاکتور (روز)',
  company_name: 'نام شرکت',
  company_phone: 'تلفن شرکت',
  company_address: 'آدرس شرکت',
  company_national_id: 'شناسه ملی',
  company_note: 'توضیح سربرگ',
};

export const DEFAULT_SETTINGS: AppSettings = {
  boardTrimMm: DEFAULT_FORMULA_CONSTANTS.boardTrimMm,
  lidClearanceMm: DEFAULT_FORMULA_CONSTANTS.lidClearanceMm,
  coverTurnInMm: DEFAULT_FORMULA_CONSTANTS.coverTurnInMm,
  defaultProfitPercent: 0,
  defaultTaxPercent: 0,
  quoteValidityDays: 7,
  companyName: 'هیراد باکس',
  companyPhone: '',
  companyAddress: '',
  companyNationalId: '',
  companyNote: '',
  updatedAt: new Date(0).toISOString(),
};

function num(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function settingsFromRows(rows: { key: string; value: string; updated_at: string }[]): AppSettings {
  const map = new Map(rows.map((row) => [row.key, row]));
  const get = (key: SettingKey) => map.get(key)?.value;
  const updatedAt = rows.reduce((latest, row) => (row.updated_at > latest ? row.updated_at : latest), DEFAULT_SETTINGS.updatedAt);
  return {
    boardTrimMm: num(get('board_trim_mm'), DEFAULT_SETTINGS.boardTrimMm),
    lidClearanceMm: num(get('lid_clearance_mm'), DEFAULT_SETTINGS.lidClearanceMm),
    coverTurnInMm: num(get('cover_turn_in_mm'), DEFAULT_SETTINGS.coverTurnInMm),
    defaultProfitPercent: num(get('default_profit_percent'), DEFAULT_SETTINGS.defaultProfitPercent),
    defaultTaxPercent: num(get('default_tax_percent'), DEFAULT_SETTINGS.defaultTaxPercent),
    quoteValidityDays: num(get('quote_validity_days'), DEFAULT_SETTINGS.quoteValidityDays),
    companyName: get('company_name') ?? DEFAULT_SETTINGS.companyName,
    companyPhone: get('company_phone') ?? DEFAULT_SETTINGS.companyPhone,
    companyAddress: get('company_address') ?? DEFAULT_SETTINGS.companyAddress,
    companyNationalId: get('company_national_id') ?? DEFAULT_SETTINGS.companyNationalId,
    companyNote: get('company_note') ?? DEFAULT_SETTINGS.companyNote,
    updatedAt,
  };
}

export async function loadSettings(db: D1Database): Promise<AppSettings> {
  const result = await db
    .prepare('SELECT key, value, updated_at FROM app_settings')
    .all<{ key: string; value: string; updated_at: string }>();
  return settingsFromRows(result.results ?? []);
}

export function settingsToRowValues(settings: AppSettings): Record<SettingKey, string> {
  return {
    board_trim_mm: String(settings.boardTrimMm),
    lid_clearance_mm: String(settings.lidClearanceMm),
    cover_turn_in_mm: String(settings.coverTurnInMm),
    default_profit_percent: String(settings.defaultProfitPercent),
    default_tax_percent: String(settings.defaultTaxPercent),
    quote_validity_days: String(settings.quoteValidityDays),
    company_name: settings.companyName,
    company_phone: settings.companyPhone,
    company_address: settings.companyAddress,
    company_national_id: settings.companyNationalId,
    company_note: settings.companyNote,
  };
}

/** ثابت‌های فرمول به شکل مورد انتظار موتور محاسبه */
export function formulaConstantsFromSettings(settings: AppSettings) {
  return {
    boardTrimMm: settings.boardTrimMm,
    lidClearanceMm: settings.lidClearanceMm,
    coverTurnInMm: settings.coverTurnInMm,
  };
}
