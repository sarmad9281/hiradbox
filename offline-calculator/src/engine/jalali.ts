import { toJalaali, toGregorian, jalaaliMonthLength } from 'jalaali-js';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

export function toEnglishDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

/**
 * اختلاف منطقه زمانی نمایش با UTC (دقیقه).
 * داده‌ها در دیتابیس به UTC ذخیره می‌شوند ولی تاریخ/ساعت در رابط کاربری
 * بر اساس وقت ایران (UTC+03:30، بدون ساعت تابستانی از ۲۰۲۲) نمایش داده می‌شود.
 */
export const DISPLAY_TIMEZONE_OFFSET_MINUTES = 210;

const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export interface JalaliDate {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function parseIso(iso: string): Date {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return new Date();
  return date;
}

/**
 * تبدیل تاریخ UTC ذخیره‌شده در دیتابیس به اجزای تاریخ شمسی در منطقه زمانی نمایش.
 */
export function toJalaliParts(iso: string): JalaliDate {
  const date = parseIso(iso);
  const shifted = new Date(date.getTime() + DISPLAY_TIMEZONE_OFFSET_MINUTES * 60 * 1000);
  const { jy, jm, jd } = toJalaali(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
  return {
    year: jy,
    month: jm,
    day: jd,
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

export function formatJalaliDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = toJalaliParts(iso);
  return toPersianDigits(`${parts.year}/${String(parts.month).padStart(2, '0')}/${String(parts.day).padStart(2, '0')}`);
}

export function formatJalaliDateLong(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = toJalaliParts(iso);
  return toPersianDigits(`${parts.day} ${JALALI_MONTHS[parts.month - 1] ?? ''} ${parts.year}`);
}

export function formatJalaliDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = toJalaliParts(iso);
  const time = `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
  return `${toPersianDigits(`${parts.year}/${String(parts.month).padStart(2, '0')}/${String(parts.day).padStart(2, '0')}`)} - ${toPersianDigits(time)}`;
}

/** تبدیل تاریخ شمسی (YYYY/MM/DD) به ISO UTC — برای input های تاریخ در رابط کاربری */
export function jalaliStringToIso(value: string): string | null {
  const normalized = toEnglishDigits(value).trim();
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(normalized);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (day > jalaaliMonthLength(year, month)) return null;
  const { gy, gm, gd } = toGregorian(year, month, day);
  const date = new Date(Date.UTC(gy, gm - 1, gd, 0, 0, 0));
  return date.toISOString();
}

/** ISO → رشته شمسی برای مقدار اولیه input */
export function isoToJalaliInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const parts = toJalaliParts(iso);
  return `${parts.year}/${String(parts.month).padStart(2, '0')}/${String(parts.day).padStart(2, '0')}`;
}

export function jalaliYear(iso: string): number {
  return toJalaliParts(iso).year;
}

export function todayJalaliInput(): string {
  return isoToJalaliInput(new Date().toISOString());
}

/**
 * قالب‌بندی عدد با جداکننده هزارگان و ارقام فارسی.
 * بدون وابستگی به ICU پیاده‌سازی شده تا در Workers و همه مرورگرها یکسان باشد.
 */
export function formatNumber(value: number, fractionDigits = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = Math.abs(safe).toFixed(fractionDigits);
  const [intPart = '0', fracPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const sign = safe < 0 ? '−' : '';
  const result = sign + grouped + (fracPart ? `٫${fracPart}` : '');
  return toPersianDigits(result);
}

export function formatToman(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatNumber(value)} تومان`;
}

export function formatRial(valueToman: number | null | undefined): string {
  if (valueToman === null || valueToman === undefined || !Number.isFinite(valueToman)) return '—';
  return `${formatNumber(valueToman * 10)} ریال`;
}

export function formatMm(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatNumber(value, digits)} میلی‌متر`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatNumber(value, 2)}٪`;
}
