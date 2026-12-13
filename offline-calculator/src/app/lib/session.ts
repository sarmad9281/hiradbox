/**
 * نشست دسترسی (trial + مجوز) — منطق قابل تست، مستقل از React.
 *
 * چرا جدا از کامپوننت؟ چون چهار رفتار حساس باید بدون DOM و با mock قابل آزمون
 * باشند (سند بازبینی §۱ تا §۳):
 *
 *  ۱) هنگام راه‌اندازی، مجوز ذخیره‌شده خودکار در Rust بررسی می‌شود؛ تا پایان
 *     بررسی، وضعیت `loading` است و محاسبه‌گر/پنل نمایش داده نمی‌شوند.
 *  ۲) در Tauri، نتیجه `trial_status` مرجع قطعی است و localStorage فقط mirror
 *     است؛ پاک‌شدن حافظه وب‌ویو trial بومی را از نو شروع نمی‌کند.
 *  ۳) وضعیت دسترسی با یک timer سبک (پیش‌فرض ۳۰ ثانیه) و همچنین هنگام
 *     focus/resume دوباره ارزیابی می‌شود؛ پس پایان trial یا انقضای مجوز بدون
 *     restart قفل می‌کند.
 *  ۴) خطای خواندن فایل trial بومی «fail closed» است: trial تازه صادر نمی‌شود.
 *
 * هیچ درخواست شبکه‌ای در این ماژول نیست؛ تنها منبع بیرونی، پوسته بومی است.
 */
import type { NativeBridge, NativeTrialStatus } from './native';
import type { DeviceIdProvider, DeviceIdentity } from './device';
import { resolveDeviceIdentity, webDeviceIdProvider } from './device';
import {
  decideAccessFromStatus,
  evaluateTrial,
  systemClock,
  touchTrial,
  type AccessDecision,
  type Clock,
  type LicenseCheck,
  type TrialStatus,
} from './license';
import { loadLocalState, saveLocalState } from './storage';
import type { LicenseState, LocalState } from './types';

export type SessionPhase = 'loading' | 'ready' | 'trial-unavailable';

export type TrialSource = 'native' | 'local';

export interface AccessSnapshot {
  phase: SessionPhase;
  /** تا وقتی phase === 'loading' این مقدار null است */
  access: AccessDecision | null;
  device: DeviceIdentity | null;
  local: LocalState;
  /** مرورگر/پیش‌نمایش: مسیر production نیست و trial محلی فقط fallback است */
  preview: boolean;
  trialSource: TrialSource;
  /** پیام فارسی خطای امن (مثلاً فایل trial بومی خراب است) */
  error: string | null;
}

export interface AccessSessionDeps {
  bridge: NativeBridge;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  clock?: Clock;
  deviceProvider?: DeviceIdProvider;
  /** دوره بازبینی وضعیت دسترسی (millisecond) */
  refreshMs?: number;
  /** زمان‌بندی تزریق‌پذیر برای تست */
  schedule?: (tick: () => void, ms: number) => () => void;
}

export const DEFAULT_REFRESH_MS = 30_000;

export const TRIAL_CORRUPT_MESSAGE =
  'فایل وضعیت دوره آزمایشی روی این دستگاه خوانا نیست. برای جلوگیری از دور زدن محدودیت، دوره جدید صادر نشد؛ لطفاً مجوز رسمی را وارد کنید یا با پشتیبانی تماس بگیرید.';

const defaultSchedule = (tick: () => void, ms: number): (() => void) => {
  const handle = globalThis.setInterval(tick, ms);
  return () => globalThis.clearInterval(handle);
};

/** آیا پاسخ بومی «فایل خراب / fail closed» است؟ */
export function isCorruptNativeTrial(native: NativeTrialStatus): boolean {
  return native.state === 'corrupt' || native.error === true;
}

/** وضعیت trial بومی (ثانیه unix) را به مدل دسترسی UI تبدیل می‌کند. */
export function trialStatusFromNative(native: NativeTrialStatus): TrialStatus {
  const startedAt = new Date(native.started_at * 1000);
  const lastSeenAt = new Date(native.last_seen_at * 1000);
  return {
    state: native.state === 'active' ? 'active' : native.state === 'clock-rollback' ? 'clock-backwards' : 'expired',
    startedAt,
    expiresAt: new Date(startedAt.getTime() + 72 * 60 * 60 * 1000),
    remainingMs: Math.max(0, native.remaining_seconds * 1000),
    clockRollback: native.state === 'clock-rollback',
    lastSeenAt,
  };
}

/** پیام فارسی هر دلیل رد مجوز */
export function licenseRejectionMessage(reason: LicenseCheck['reason']): string {
  switch (reason) {
    case 'device-mismatch':
      return 'این مجوز برای دستگاه دیگری صادر شده است.';
    case 'expired':
      return 'این مجوز منقضی شده است.';
    case 'not-yet-valid':
      return 'تاریخ شروع این مجوز در آینده است؛ ساعت دستگاه را بررسی کنید.';
    case 'bad-signature':
      return 'امضای مجوز معتبر نیست (فایل دست‌کاری شده است).';
    case 'invalid-license':
      return 'ساختار فایل مجوز درست نیست.';
    default:
      return 'مجوز پذیرفته نشد.';
  }
}

export interface AccessSession {
  /** نقطه شروع: شناسه دستگاه، trial و مجوز ذخیره‌شده را بررسی می‌کند */
  start(): Promise<AccessSnapshot>;
  /** بازبینی فوری (فراخوانی از timer، focus یا resume) */
  refresh(): Promise<AccessSnapshot>;
  /** فعال‌سازی با مجوز واردشده؛ خطای فارسی یا null */
  activate(license: LicenseState): Promise<string | null>;
  snapshot(): AccessSnapshot;
  subscribe(listener: (snapshot: AccessSnapshot) => void): () => void;
  dispose(): void;
}

export function createAccessSession(deps: AccessSessionDeps): AccessSession {
  const clock = deps.clock ?? systemClock;
  const refreshMs = deps.refreshMs ?? DEFAULT_REFRESH_MS;
  const schedule = deps.schedule ?? defaultSchedule;
  const provider = deps.deviceProvider ?? (deps.bridge.available ? nativeProvider(deps.bridge) : webDeviceIdProvider);

  let local: LocalState = loadLocalState(deps.storage, clock.now());
  let device: DeviceIdentity | null = null;
  let licenseCheck: LicenseCheck | null = null;
  let nativeTrial: TrialStatus | null = null;
  let phase: SessionPhase = 'loading';
  let error: string | null = null;
  let trialSource: TrialSource = deps.bridge.available ? 'native' : 'local';
  let disposed = false;
  let started = false;
  let busy = false;
  let cancelTimer: (() => void) | null = null;

  const listeners = new Set<(snapshot: AccessSnapshot) => void>();

  function trialStatus(): TrialStatus {
    return nativeTrial ?? evaluateTrial(local.trial, clock);
  }

  function snapshot(): AccessSnapshot {
    let access: AccessDecision | null = null;
    if (phase !== 'loading') {
      access = decideAccessFromStatus(
        phase === 'trial-unavailable' ? { ...trialStatus(), state: 'expired' } : trialStatus(),
        licenseCheck,
        clock,
      );
      // خرابی trial فقط دوره رایگان را می‌بندد؛ یک مجوز امضاشده و معتبر همچنان
      // باید بتواند برنامه را باز کند.
      if (phase === 'trial-unavailable' && !access.canUseApp) {
        access = { ...access, message: error ?? TRIAL_CORRUPT_MESSAGE };
      }
    }
    return { phase, access, device, local, preview: !deps.bridge.available, trialSource, error };
  }

  function emit() {
    if (disposed) return;
    const next = snapshot();
    for (const listener of listeners) listener(next);
  }

  function persistTrial(nextTrial: LocalState['trial']) {
    local = { ...local, trial: nextTrial };
    saveLocalState(local, deps.storage);
  }

  /** trial بومی را مرجع می‌کند و mirror محلی را هم‌گام می‌سازد */
  function applyNativeTrial(native: NativeTrialStatus) {
    trialSource = 'native';
    nativeTrial = trialStatusFromNative(native);
    persistTrial({
      startedAt: nativeTrial.startedAt.toISOString(),
      lastSeenAt: nativeTrial.lastSeenAt.toISOString(),
      expired: nativeTrial.state !== 'active',
    });
  }

  function failClosed() {
    phase = 'trial-unavailable';
    error = TRIAL_CORRUPT_MESSAGE;
    nativeTrial = null;
    licenseCheck = null;
  }

  /** مسیر محلی (پیش‌نمایش مرورگر): trial از localStorage، با ثبت آخرین بازدید */
  function applyLocalTrial() {
    trialSource = 'local';
    nativeTrial = null;
    persistTrial(touchTrial(local.trial, clock));
  }

  async function verifyStoredLicense(): Promise<void> {
    const stored = local.license;
    if (!stored) {
      licenseCheck = null;
      return;
    }
    if (!deps.bridge.available || !device) {
      // پیش‌نمایش مرورگر: امضا قابل بررسی نیست؛ مجوز تأییدشده تلقی نمی‌شود
      licenseCheck = { ok: false, reason: 'bad-signature', expiresAt: null, customerName: stored.customerName || null };
      return;
    }
    licenseCheck = await deps.bridge.verifyLicense(stored).catch(() => ({
      ok: false,
      reason: 'invalid-license' as LicenseCheck['reason'],
      expiresAt: null,
      customerName: stored.customerName || null,
    }));
    if (licenseCheck.ok) {
      local = { ...local, licenseVerifiedAt: clock.now().toISOString() };
      saveLocalState(local, deps.storage);
    }
  }

  async function bootstrap(): Promise<AccessSnapshot> {
    phase = 'loading';
    error = null;
    emit();

    device = await resolveDeviceIdentity(local, provider).catch(() => null);
    let trialUnavailable = false;

    if (deps.bridge.available) {
      try {
        const native = await deps.bridge.trialStatus();
        if (!native || isCorruptNativeTrial(native)) {
          trialUnavailable = true;
          failClosed();
        } else {
          applyNativeTrial(native);
        }
      } catch {
        trialUnavailable = true;
        failClosed();
      }
    } else {
      applyLocalTrial();
    }

    await verifyStoredLicense();
    if (!trialUnavailable) phase = 'ready';
    emit();
    return snapshot();
  }

  async function refresh(): Promise<AccessSnapshot> {
    if (disposed || busy) return snapshot();
    busy = true;
    try {
      if (deps.bridge.available) {
        try {
          const native = await (deps.bridge.trialTouch?.() ?? deps.bridge.trialStatus());
          if (!native || isCorruptNativeTrial(native)) {
            failClosed();
          } else {
            applyNativeTrial(native);
            if (phase === 'trial-unavailable') {
              phase = 'ready';
              error = null;
            }
          }
        } catch {
          failClosed();
        }
      } else {
        applyLocalTrial();
      }

      await verifyStoredLicense();
      if (phase !== 'trial-unavailable') phase = 'ready';
      emit();
      return snapshot();
    } finally {
      busy = false;
    }
  }

  function start(): Promise<AccessSnapshot> {
    if (started) return Promise.resolve(snapshot());
    started = true;
    return bootstrap().then((result) => {
      if (!disposed && !cancelTimer) {
        cancelTimer = schedule(() => {
          void refresh();
        }, refreshMs);
      }
      return result;
    });
  }

  async function activate(license: LicenseState): Promise<string | null> {
    if (!device) return 'شناسه دستگاه هنوز آماده نیست؛ چند لحظه بعد دوباره تلاش کنید.';
    const check = await deps.bridge.verifyLicense(license).catch(() => ({
      ok: false,
      reason: 'invalid-license' as LicenseCheck['reason'],
      expiresAt: null,
      customerName: null,
    }));
    if (!check.ok) return licenseRejectionMessage(check.reason);

    local = { ...local, license, licenseVerifiedAt: clock.now().toISOString() };
    saveLocalState(local, deps.storage);
    licenseCheck = check;
    if (phase !== 'trial-unavailable') {
      phase = 'ready';
      error = null;
    }
    emit();
    return null;
  }

  return {
    start,
    refresh,
    activate,
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      cancelTimer?.();
      cancelTimer = null;
      listeners.clear();
    },
  };
}

function nativeProvider(bridge: NativeBridge): DeviceIdProvider {
  return {
    nativeIdentity: async () => {
      if (!bridge.available) return null;
      const result = await bridge.deviceIdentity();
      return { finalDeviceId: result.finalDeviceId, source: result.source };
    },
  };
}
