/**
 * تبدیل متن ورودی کاربر به عدد.
 *
 * کاربر ممکن است با صفحه‌کلید فارسی تایپ کند («۲۰۰») یا با ارقام لاتین («200»)،
 * جداکننده اعشار فارسی «٫» بگذارد یا جداکننده هزارگان «٬»/«,» بنویسد. همه این
 * حالت‌ها باید یک عدد درست بدهند. اگر ورودی عدد نباشد، ‎''‎ برگردانده می‌شود تا
 * اعتبارسنجی پیام «وارد کنید» بدهد.
 */
import { toEnglishDigits } from '../../engine/jalali';

export function toNumberValue(raw: string): number | '' {
  const normalized = toEnglishDigits(raw)
    // جداکننده اعشار فارسی/عربی → نقطه، جداکننده هزارگان → حذف
    .replace(/[\u066B\u060C]/g, '.')
    .replace(/[,\s\u066C\u066B]/g, '');
  if (normalized.trim() === '' || normalized === '-' || normalized === '.' || normalized === '-.') return '';
  const value = Number(normalized);
  return Number.isFinite(value) ? value : '';
}

/** فقط نویسه‌های مجاز عددی؛ حروف، برچسب HTML و علائم دیگر حذف می‌شوند. */
export function sanitizeNumericText(raw: string): string {
  // خط تیره در انتهای کلاس قرار می‌گیرد تا نیازی به escape نباشد
  return raw.replace(/[^0-9\u06F0-\u06F9\u0660-\u0669.,\u066B\u066C-]/g, '');
}
