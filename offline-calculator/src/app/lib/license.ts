/**
 * قفل آفلاین: دوره آزمایشی ۷۲ ساعته + مجوز امضاشده مخصوص دستگاه.
 *
 * صداقت فنی (سند §۱۴.۱): این قفل کامل آفلاین است و «امنیت مطلق» ندارد؛ هر کس
 * به فایل داده برنامه دسترسی داشته باشد می‌تواند آن را حذف کند و trial را از
 * نو شروع کند. طراحی فقط جلوی استفاده معمولی بدون مجوز را می‌گیرد.
 *
 * اعتبارسنجی امضا در دو لایه است: این ماژول (برای UI و تست) و فرمان بومی Rust
 * (`src-tauri/src/license.rs`) که منبع نهایی تصمیم است.
 */
import type { LicenseState, TrialState } from './types';

export const TRIAL_HOURS = 72;
export const TRIAL_MS = TRIAL_HOURS * 60 * 60 * 1000;

/** ~~minute~~ ارفاق: چند دقیقه تحمل برای اختلاف ساعت‌های کوچک */
export const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export type TrialReason =
  | 'active'
  | 'expired'
  | 'clock-backwards';

export interface TrialStatus {
  state: TrialReason;
  startedAt: Date;
  expiresAt: Date;
  remainingMs: number;
  /** ساعت دستگاه عقب رفته است؟ */
  clockRollback: boolean;
  /** آخرین زمان معتبر دیده‌شده */
  lastSeenAt: Date;
}

/**
 * وضعیت trial را از روی وضعیت ذخیره‌شده و ساعت جاری محاسبه می‌کند.
 * تابع pure است و ساعت از بیرون تزریق می‌شود تا تست قطعی باشد.
 */
export function evaluateTrial(trial: TrialState, clock: Clock = systemClock): TrialStatus {
  const now = clock.now();
  const startedAt = new Date(trial.startedAt);
  const lastSeen = new Date(trial.lastSeenAt);
  const expiresAt = new Date(startedAt.getTime() + TRIAL_MS);

  const remainingMs = Math.max(0, expiresAt.getTime() - now.getTime());
  const clockRollback = Number.isFinite(lastSeen.getTime()) && now.getTime() + CLOCK_SKEW_TOLERANCE_MS < lastSeen.getTime();

  let state: TrialReason = 'active';
  if (trial.expired) state = 'expired';
  else if (clockRollback) state = 'clock-backwards';
  else if (remainingMs <= 0) state = 'expired';

  return { state, startedAt, expiresAt, remainingMs, clockRollback, lastSeenAt: lastSeen };
}

/** به‌روزرسانی trial با «الان» — lastSeenAt فقط جلو می‌رود. */
export function touchTrial(trial: TrialState, clock: Clock = systemClock): TrialState {
  const now = clock.now();
  const lastSeen = new Date(trial.lastSeenAt);
  const nextLastSeen = Number.isFinite(lastSeen.getTime()) && lastSeen.getTime() > now.getTime() ? lastSeen : now;
  const status = evaluateTrial(trial, clock);
  return {
    startedAt: trial.startedAt,
    lastSeenAt: nextLastSeen.toISOString(),
    expired: trial.expired || status.state === 'expired',
  };
}

/* -------------------------------------------------------------------------- */
/*                                  مجوز                                      */
/* -------------------------------------------------------------------------- */

export const LICENSE_VERSION = 1;

/**
 * نویسه‌های ممنوع در فیلدهای متنی مجوز (سند بازبینی §۶).
 *
 * payload متعارف با `|` به هم متصل می‌شود؛ اگر یک فیلد خودش `|` یا newline یا
 * نویسه کنترلی داشته باشد، مرز فیلدها مبهم می‌شود و دو مجوز مختلف می‌توانند
 * payload یکسان بسازند. پس هم ابزار صدور و هم بررسی‌کننده این نویسه‌ها را رد
 * می‌کنند.
 */
// نویسه‌های کنترلی عمداً در الگو هستند؛ هدف همین است.
// eslint-disable-next-line no-control-regex
export const LICENSE_FIELD_FORBIDDEN = /[|\r\n\u0000-\u001F\u007F]/;

/**
 * امضا (base64) نباید newline یا نویسه کنترلی داشته باشد؛ ولی `|` در آن
 * مجاز است چون خودِ امضا نیست که مرز payload را می‌سازد.
 */
// eslint-disable-next-line no-control-regex
export const LICENSE_SIGNATURE_FORBIDDEN = /[\r\n\u0000-\u001F\u007F]/;

/** آیا فیلدهای متنی مجوز امن (بدون مرز‌شکن) هستند؟ */
export function hasSafeLicenseFields(
  license: Pick<LicenseState, 'licenseId' | 'deviceId' | 'customerName' | 'issuedAt' | 'expiresAt' | 'edition'>,
): boolean {
  return [license.licenseId, license.deviceId, license.customerName, license.issuedAt, license.expiresAt, license.edition].every(
    (value) => typeof value === 'string' && !LICENSE_FIELD_FORBIDDEN.test(value),
  );
}

/**
 * payload متعارف برای امضا. ترتیب کلیدها و قالب رشته‌ای قطعی است تا امضای
 * تولیدشده در Rust و ابزار صدور مجوز یکسان باشد:
 *
 *   hiradbox-license-v1|<licenseId>|<deviceId>|<customerName>|<issuedAt>|<expiresAt>|<edition>
 */
export function canonicalLicensePayload(license: Pick<LicenseState, 'licenseId' | 'deviceId' | 'customerName' | 'issuedAt' | 'expiresAt' | 'edition'>): string {
  return [
    'hiradbox-license-v1',
    license.licenseId,
    license.deviceId,
    license.customerName,
    license.issuedAt,
    license.expiresAt,
    license.edition,
  ].join('|');
}

export type LicenseCheckReason =
  | 'valid'
  | 'device-mismatch'
  | 'expired'
  | 'not-yet-valid'
  | 'bad-signature'
  | 'invalid-license';

export interface LicenseCheck {
  ok: boolean;
  reason: LicenseCheckReason;
  /** تاریخ پایان برای نمایش */
  expiresAt: Date | null;
  customerName: string | null;
}

export interface LicenseVerifier {
  /** بررسی امضای Ed25519 روی payload متعارف. */
  verify(payload: string, signature: string): Promise<boolean> | boolean;
}

/** بررسی ساختاری + زمان + دستگاه + امضا. */
export async function verifyLicense(
  license: LicenseState,
  deviceId: string,
  verifier: LicenseVerifier,
  clock: Clock = systemClock,
): Promise<LicenseCheck> {
  const empty = { expiresAt: null, customerName: null };

  if (
    !license ||
    typeof license.signature !== 'string' ||
    LICENSE_SIGNATURE_FORBIDDEN.test(license.signature) ||
    license.signature.length < 32 ||
    typeof license.deviceId !== 'string' ||
    typeof license.expiresAt !== 'string' ||
    typeof license.issuedAt !== 'string' ||
    license.licenseVersion !== LICENSE_VERSION
  ) {
    return { ok: false, reason: 'invalid-license', ...empty };
  }

  // مرز فیلدها در payload متعارف نباید ابهام داشته باشد
  if (!hasSafeLicenseFields(license)) {
    return { ok: false, reason: 'invalid-license', ...empty };
  }

  const issuedAt = new Date(license.issuedAt);
  const expiresAt = new Date(license.expiresAt);
  const meta = { expiresAt, customerName: license.customerName };

  if (!Number.isFinite(issuedAt.getTime()) || !Number.isFinite(expiresAt.getTime())) {
    return { ok: false, reason: 'invalid-license', ...empty };
  }
  if (license.deviceId !== deviceId) {
    return { ok: false, reason: 'device-mismatch', ...meta };
  }

  const now = clock.now().getTime();
  if (expiresAt.getTime() <= now) return { ok: false, reason: 'expired', ...meta };
  if (issuedAt.getTime() > now + CLOCK_SKEW_TOLERANCE_MS) return { ok: false, reason: 'not-yet-valid', ...meta };

  const ok = await verifier.verify(canonicalLicensePayload(license), license.signature);
  if (!ok) return { ok: false, reason: 'bad-signature', ...meta };

  return { ok: true, reason: 'valid', ...meta };
}

export const LICENSE_REASON_LABELS: Record<LicenseCheckReason, string> = {
  valid: 'مجوز معتبر است.',
  'device-mismatch': 'این مجوز برای دستگاه دیگری صادر شده است.',
  expired: 'این مجوز منقضی شده است.',
  'not-yet-valid': 'تاریخ شروع این مجوز در آینده است؛ ساعت دستگاه را بررسی کنید.',
  'bad-signature': 'امضای مجوز معتبر نیست (فایل دست‌کاری شده است).',
  'invalid-license': 'ساختار فایل مجوز درست نیست.',
};

export type AccessState = 'licensed' | 'trial' | 'trial-expired';

export interface AccessDecision {
  state: AccessState;
  /** آیا محاسبه و پنل مدیریت باز است؟ */
  canUseApp: boolean;
  trial: TrialStatus;
  license: LicenseCheck | null;
  message: string;
}

/**
 * تصمیم نهایی دسترسی از روی یک `TrialStatus` آماده.
 *
 * این شکل تابع لازم است چون در Tauri وضعیت trial از پوسته بومی می‌آید و باید
 * همان (نه trial محلی) مبنای قفل باشد (سند بازبینی §۲).
 *
 * ترتیب: مجوز معتبر → trial فعال → قفل. وقتی trial تمام شده، تنظیمات پاک
 * نمی‌شود؛ فقط ورود به محاسبه و پنل بسته است.
 */
export function decideAccessFromStatus(
  trialStatus: TrialStatus,
  license: LicenseCheck | null,
  clock: Clock = systemClock,
): AccessDecision {
  const now = clock.now().getTime();
  // اگر عمر مجوز در همین نشست تمام شود، بدون نیاز به restart قفل می‌شود
  const licenseStillValid =
    Boolean(license && license.ok) && (!license?.expiresAt || license.expiresAt.getTime() > now);

  if (license && license.ok && licenseStillValid) {
    return {
      state: 'licensed',
      canUseApp: true,
      trial: trialStatus,
      license,
      message: `مجوز معتبر تا ${license.expiresAt?.toISOString() ?? ''}`,
    };
  }
  if (trialStatus.state === 'active') {
    return { state: 'trial', canUseApp: true, trial: trialStatus, license, message: 'دوره آزمایشی فعال است.' };
  }
  const reason =
    license && license.ok && !licenseStillValid
      ? 'مجوز شما در همین نشست به پایان رسید؛ برای ادامه، مجوز تمدیدشده را وارد کنید.'
      : trialStatus.state === 'clock-backwards'
        ? 'ساعت دستگاه عقب رفته است؛ برای ادامه، مجوز رسمی را وارد کنید.'
        : 'دوره آزمایشی ۷۲ ساعته به پایان رسیده است. برای ادامه، مجوز رسمی را وارد کنید.';
  return { state: 'trial-expired', canUseApp: false, trial: trialStatus, license, message: reason };
}

/** تصمیم دسترسی از روی trial ذخیره‌شده (مسیر محلی/پیش‌نمایش). */
export function decideAccess(trial: TrialState, license: LicenseCheck | null, clock: Clock = systemClock): AccessDecision {
  return decideAccessFromStatus(evaluateTrial(trial, clock), license, clock);
}

/** فایل مجوز: همان شیء LicenseState (JSON) */
export function parseLicenseFile(raw: string): { ok: true; license: LicenseState } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'فایل مجوز معتبر نیست (JSON خراب است).' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, error: 'ساختار فایل مجوز درست نیست.' };
  const record = data as Record<string, unknown>;
  const required = ['licenseId', 'deviceId', 'customerName', 'issuedAt', 'expiresAt', 'signature'];
  for (const key of required) {
    if (typeof record[key] !== 'string' || (record[key] as string).length === 0) {
      return { ok: false, error: 'فایل مجوز کامل نیست (فیلدهای لازم موجود نیست).' };
    }
  }
  const license: LicenseState = {
    licenseVersion: typeof record.licenseVersion === 'number' ? record.licenseVersion : LICENSE_VERSION,
    licenseId: record.licenseId as string,
    deviceId: record.deviceId as string,
    customerName: record.customerName as string,
    issuedAt: record.issuedAt as string,
    expiresAt: record.expiresAt as string,
    edition: typeof record.edition === 'string' ? record.edition : 'standard',
    signature: record.signature as string,
  };
  if (!hasSafeLicenseFields(license) || LICENSE_SIGNATURE_FORBIDDEN.test(license.signature)) {
    return { ok: false, error: 'فایل مجوز شامل نویسه‌های غیرمجاز (| یا newline) در فیلدهای خود است.' };
  }
  return { ok: true, license };
}
