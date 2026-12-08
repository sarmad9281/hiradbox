/**
 * حساب پول دقیق، بدون خطای ممیز شناور.
 *
 * واحد داخلی: «میکروتومان» = ۱/۱٬۰۰۰٬۰۰۰ تومان، به‌صورت BigInt.
 * هر ورودی کاربر (تومان یا درصد) از رشته به‌صورت دقیق تبدیل می‌شود، ضرب درصد
 * با تقسیم صحیح و گردکردن نیم‌به‌بالا در همان مقیاس انجام می‌شود، و هیچ
 * `Math.round` اجباری روی سود/مالیات/مبلغ نهایی اعمال نمی‌شود.
 */
export const MICRO_PER_TOMAN = 1_000_000n;

export type Micro = bigint;

const DECIMAL = /^-?\d*(?:\.\d*)?$/;

/** تبدیل عدد/رشته تومانی به میکروتومان، بدون عبور از ممیز شناور. */
export function toMicro(value: number | string): Micro {
  const text = typeof value === 'number' ? numberToPlainString(value) : value.trim().replace(/,/g, '');
  if (text === '' || text === '-' || !DECIMAL.test(text)) return 0n;
  const negative = text.startsWith('-');
  const body = negative ? text.slice(1) : text;
  const [whole = '0', frac = ''] = body.split('.');
  // BigInt("0088") خطا می‌دهد؛ صفرهای ابتدایی باید حذف شوند
  const wholePart = whole.replace(/^0+/, '') || '0';
  const fracPart = (frac + '000000').slice(0, 6) || '0';
  const magnitude = BigInt(wholePart) * MICRO_PER_TOMAN + BigInt(fracPart);
  return negative ? -magnitude : magnitude;
}

/** اعداد JS را بدون نماد علمی به رشته تبدیل می‌کند (مثلاً 1e-7). */
function numberToPlainString(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  const text = value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return text === '' || text === '-' ? '0' : text;
}

/** میکروتومان → عدد تومان برای نمایش/ذخیره. */
export function fromMicro(micro: Micro): number {
  return Number(micro) / 1_000_000;
}

/** یک درصد (مثلاً «۹٫۵») را به‌صورت کسری دقیق با ۶ رقم اعشار برمی‌گرداند. */
function percentFraction(percent: number | string): { numerator: Micro; denominator: bigint } {
  return { numerator: toMicro(percent), denominator: MICRO_PER_TOMAN };
}

function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) return 0n;
  const negative = numerator < 0n !== denominator < 0n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/** درصدی از یک مبلغ: base × percent / ۱۰۰ — دقیق، بدون گردکردن به تومان. */
export function percentOf(base: Micro, percent: number | string): Micro {
  const { numerator, denominator } = percentFraction(percent);
  return divideRoundHalfUp(base * numerator, denominator * 100n);
}

/**
 * تقسیم مبلغ (در میکروتومان) بر تعداد، با حفظ دقت میکرو.
 * مثال: ۱٬۰۱۷٫۵۳۷۵ تومان ÷ ۳ = ۳۳۹٫۱۷۹۱۶۶ تومان (دقت ۱e-6 تومان).
 */
export function divideMoney(value: Micro, divisor: number): Micro {
  if (divisor <= 0) return 0n;
  return divideRoundHalfUp(value, BigInt(Math.trunc(divisor)));
}

export function ceilSafeNumber(value: number): number {
  return Math.ceil(value - 1e-9);
}

/** تعداد شیت/ورق پس از اعمال درصد ضایعات (گرد به بالا). */
export function applyWaste(sheets: number, wastePercent: number): number {
  if (!Number.isFinite(wastePercent) || wastePercent <= 0) return sheets;
  return ceilSafeNumber(sheets * (1 + wastePercent / 100));
}
