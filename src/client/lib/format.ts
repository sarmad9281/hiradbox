import { formatNumber } from '../../shared/jalali';

export {
  formatJalaliDate,
  formatJalaliDateLong,
  formatJalaliDateTime,
  formatMm,
  formatNumber,
  formatPercent,
  formatRial,
  formatToman,
  isoToJalaliInput,
  jalaliStringToIso,
  toEnglishDigits,
  toPersianDigits,
  todayJalaliInput,
} from '../../shared/jalali';

/** برچسب خوانای سایز شیت روکش: سانتی‌متر اگر دقیق تقسیم شود، وگرنه میلی‌متر */
export function coverSheetSizeLabel(widthMm: number, heightMm: number): string {
  if (widthMm % 10 === 0 && heightMm % 10 === 0) {
    return `${formatNumber(widthMm / 10)}×${formatNumber(heightMm / 10)} سانتی‌متر`;
  }
  return `${formatNumber(widthMm)}×${formatNumber(heightMm)} میلی‌متر`;
}

/** تبدیل ورودی متنی کاربر (با جداکننده یا ارقام فارسی) به عدد */
export function parseNumericInput(value: string): number | null {
  const normalized = value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    // جداکننده اعشار فارسی/عربی (ممیز روی صفحه‌کلید فارسی)
    .replace(/٫/g, '.')
    .replace(/[,٬\s]/g, '')
    .trim();
  if (normalized === '') return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function formatInputNumber(value: number | '' | null | undefined): string {
  if (value === '' || value === null || value === undefined) return '';
  if (!Number.isFinite(value)) return '';
  const [intPart = '0', fracPart] = String(value).split('.');
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '٬') + (fracPart ? `.${fracPart}` : '');
}

export const QUOTE_STATUS_LABELS: Record<string, string> = {
  draft: 'پیش‌نویس',
  final: 'نهایی',
  cancelled: 'لغو شده',
};

export const COVER_KIND_LABELS: Record<string, string> = {
  glossy: 'گلاسه',
  fantasy: 'فانتزی',
  printed: 'چاپی',
  custom: 'سفارشی',
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'مدیر',
  staff: 'کارمند',
};
