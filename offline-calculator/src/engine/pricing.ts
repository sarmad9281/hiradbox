/**
 * قیمت‌گذاری نسخه آفلاین (سند §۹).
 *
 * ترتیب قطعی:
 *   جمع پایه = مقوا + روکش + چاپ + سلفون + اجرت + قالب + کلیشه + طلاکوب + متعلقات + حمل + سایر
 *   سود = جمع پایه × درصد سود / ۱۰۰
 *   پس از سود = جمع پایه + سود
 *   مالیات (اگر روشن) = پس از سود × درصد مالیات / ۱۰۰
 *   مبلغ نهایی = پس از سود + مالیات
 *   قیمت هر عدد = مبلغ نهایی / تعداد
 *
 * «بدون گردکردن»: هیچ Math.round اجباری روی سود/مالیات/نهایی/واحد نیست؛ همه
 * محاسبات در واحد میکروتومان با BigInt انجام می‌شود و فقط برای نمایش، رقم‌های
 * اضافی حذف می‌شوند.
 *
 * تخفیف در نسخه اول حذف شده است (تأیید نشده بود).
 */
import { MICRO_PER_TOMAN, divideMoney, fromMicro, percentOf, toMicro, type Micro } from './money';

/** نوع نرخ: مبلغ ثابت کل سفارش یا نرخ به‌ازای هر شیت روکش */
export type RateMode = 'per-sheet' | 'total';

export interface CostLine<T = number> {
  amount: T;
  mode: RateMode;
}

export interface PricingInput {
  /** مقوا */
  boardSheetPriceToman: number | string;
  boardSheets: number;
  /** روکش */
  coverSheetPriceToman: number | string;
  coverSheets: number;
  /** چاپ */
  print: CostLine<number | string>;
  /** سلفون (مستقل از چاپ) */
  serlon?: CostLine<number | string>;
  /** سایر هزینه‌های دستی؛ همه مبلغ کل سفارش */
  servicesCostToman?: number | string;
  dieCostToman?: number | string;
  clicheCostToman?: number | string;
  foilCostToman?: number | string;
  accessoriesCostToman?: number | string;
  shippingCostToman?: number | string;
  otherCostToman?: number | string;
  /** سود و مالیات */
  profitPercent: number | string;
  taxEnabled: boolean;
  taxPercent: number | string;
  quantity: number;
}

export interface PricingBreakdown {
  /** مقادیر دقیق برای نمایش/ذخیره */
  boardCostToman: number;
  coverCostToman: number;
  printCostToman: number;
  serlonCostToman: number;
  servicesCostToman: number;
  dieCostToman: number;
  clicheCostToman: number;
  foilCostToman: number;
  accessoriesCostToman: number;
  shippingCostToman: number;
  otherCostToman: number;
  materialsCostToman: number;
  baseCostToman: number;
  profitToman: number;
  afterProfitToman: number;
  taxToman: number;
  finalTotalToman: number;
  unitPriceToman: number;
  /** معادل ریالی مبلغ نهایی */
  finalTotalRial: number;
}

function lineCost(line: CostLine<number | string> | undefined, coverSheets: number): Micro {
  if (!line) return 0n;
  const rate = toMicro(line.amount);
  if (line.mode === 'per-sheet') {
    // نرخ (میکروتومان) × تعداد شیت = میکروتومان
    return rate * BigInt(Math.max(0, Math.trunc(coverSheets)));
  }
  return rate;
}

/** محاسبه کامل قیمت‌گذاری (pure، بدون وابستگی به UI). */
export function computePricing(input: PricingInput): PricingBreakdown {
  const coverSheets = Math.max(0, Math.trunc(input.coverSheets));
  const boardSheets = Math.max(0, Math.trunc(input.boardSheets));

  // همه‌جا واحد «میکروتومان» است؛ تبدیل به تومان فقط در خروجی انجام می‌شود
  const boardCost = toMicro(input.boardSheetPriceToman) * BigInt(boardSheets);
  const coverCost = toMicro(input.coverSheetPriceToman) * BigInt(coverSheets);
  const printCost = lineCost(input.print, coverSheets);
  const serlonCost = lineCost(input.serlon, coverSheets);

  const extra: [keyof PricingBreakdown, number | string | undefined][] = [
    ['servicesCostToman', input.servicesCostToman],
    ['dieCostToman', input.dieCostToman],
    ['clicheCostToman', input.clicheCostToman],
    ['foilCostToman', input.foilCostToman],
    ['accessoriesCostToman', input.accessoriesCostToman],
    ['shippingCostToman', input.shippingCostToman],
    ['otherCostToman', input.otherCostToman],
  ];

  const extras: Record<string, Micro> = {};
  let extrasSum = 0n;
  for (const [key, value] of extra) {
    const amount = toMicro(value ?? 0);
    extras[key] = amount;
    extrasSum += amount;
  }

  const materialsCost = boardCost + coverCost;
  const baseCost = materialsCost + printCost + serlonCost + extrasSum;
  const profit = percentOf(baseCost, input.profitPercent);
  const afterProfit = baseCost + profit;
  const tax = input.taxEnabled ? percentOf(afterProfit, input.taxPercent) : 0n;
  const finalTotal = afterProfit + tax;
  const unitPrice = divideMoney(finalTotal, input.quantity);

  return {
    boardCostToman: fromMicro(boardCost),
    coverCostToman: fromMicro(coverCost),
    printCostToman: fromMicro(printCost),
    serlonCostToman: fromMicro(serlonCost),
    servicesCostToman: fromMicro(extras.servicesCostToman ?? 0n),
    dieCostToman: fromMicro(extras.dieCostToman ?? 0n),
    clicheCostToman: fromMicro(extras.clicheCostToman ?? 0n),
    foilCostToman: fromMicro(extras.foilCostToman ?? 0n),
    accessoriesCostToman: fromMicro(extras.accessoriesCostToman ?? 0n),
    shippingCostToman: fromMicro(extras.shippingCostToman ?? 0n),
    otherCostToman: fromMicro(extras.otherCostToman ?? 0n),
    materialsCostToman: fromMicro(materialsCost),
    baseCostToman: fromMicro(baseCost),
    profitToman: fromMicro(profit),
    afterProfitToman: fromMicro(afterProfit),
    taxToman: fromMicro(tax),
    finalTotalToman: fromMicro(finalTotal),
    unitPriceToman: fromMicro(unitPrice),
    finalTotalRial: fromMicro(finalTotal * 10n),
  };
}

/** قیمت یک ورق مقوا از نرخ کیلویی و وزن ورق (بدون گردکردن اجباری). */
export function boardSheetPrice(pricePerKgToman: number | string, sheetWeightKg: number | string): number {
  // (تومان/کیلو × کیلو) → تومان، با ضرب در مقیاس میکرو و تقسیم دوباره
  const price = toMicro(pricePerKgToman);
  const weight = toMicro(sheetWeightKg);
  return fromMicro((price * weight) / MICRO_PER_TOMAN);
}

/** نمایش ریال */
export function toRial(toman: number): number {
  return fromMicro(toMicro(toman) * 10n);
}
