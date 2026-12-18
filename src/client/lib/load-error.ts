import { ApiError } from './api';

/**
 * طبقه‌بندی خطاهای بررسی نشست (AuthProvider.load) — منبع واحد متن‌های فارسی بنر ارتباط.
 * هر علت، عنوان و متن خود را دارد تا «قطع ارتباط» به‌اشتباه به کندی شبکه، خطای سرور
 * یا پاسخ غیرمنتظره نسبت داده نشود. دکمهٔ «تلاش دوباره» در همه موارد یکسان است.
 */
export interface ConnectionErrorInfo {
  title: string;
  detail: string;
}

export const LOAD_ERRORS = {
  /** اتصال برقرار نشد یا پاسخی نرسید (قطع شبکه، رد شدن درخواست) */
  network: {
    title: 'ارتباط با سامانه برقرار نشد',
    detail:
      'اتصال اینترنت را بررسی کنید و «تلاش دوباره» را بزنید. اگر پیش‌تر وارد شده بودید، نشست شما از بین نرفته است؛ اول «تلاش دوباره» را بزنید.',
  },
  /** مهلت مشترک ۱۲ ثانیهٔ خودمان تمام شد — سرور شاید سالم باشد */
  deadline: {
    title: 'بررسی نشست بیش از حد طول کشید',
    detail:
      'پاسخ سامانه حدود ۱۲ ثانیه طول کشید. اتصال اینترنت را بررسی و «تلاش دوباره» را بزنید. اگر قبلاً وارد شده بودید نشست شما محفوظ است.',
  },
  /** سرور خطای ۵xx داد */
  server: {
    title: 'خطای سامانه',
    detail: 'سامانه در پردازش درخواست مشکل دارد. چند لحظه دیگر «تلاش دوباره» را بزنید.',
  },
  /** سرور پاسخ داد ولی بدنهٔ JSON قابل پردازش نبود (مثلاً HTML) */
  protocol: {
    title: 'پاسخ نامعتبر از سرور',
    detail: 'پاسخ قابل پردازش دریافت نشد. «تلاش دوباره» را بزنید؛ اگر ادامه داشت صفحه را دوباره بارگذاری کنید.',
  },
  /** auth/me پاسخ داده ولی setup/status ناقص ماند — ارتباط قطع نیست */
  setupStatus: {
    title: 'وضعیت راه‌اندازی بررسی نشد',
    detail: 'سرور پاسخ داد اما وضعیت راه‌اندازی سامانه کامل دریافت نشد. «تلاش دوباره» را بزنید.',
  },
} as const satisfies Record<string, ConnectionErrorInfo>;

/** خطا را برای نمایش بنر ارتباط طبقه‌بندی می‌کند. deadlineHit یعنی مهلت ۱۲ ثانیهٔ خودمان فعال شده است. */
export function classifyLoadError(error: unknown, deadlineHit: boolean): ConnectionErrorInfo {
  if (deadlineHit) return LOAD_ERRORS.deadline;
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_RESPONSE') return LOAD_ERRORS.protocol;
    if (error.status >= 500) return LOAD_ERRORS.server;
  }
  return LOAD_ERRORS.network;
}
