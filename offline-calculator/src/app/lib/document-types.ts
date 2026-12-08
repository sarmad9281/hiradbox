/**
 * قرارداد حداقلی خروجی محاسبه که ماژول اسناد به آن نیاز دارد.
 * جدا نگه‌داشتن این قرارداد باعث می‌شود ساخت اسناد در تست ساده و مستقل باشد.
 */
import type { QuoteEngineResult } from '../../engine/quote-engine';

export type CalculationOutcomeLike = {
  result: QuoteEngineResult | null;
};
