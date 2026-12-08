/**
 * پل به پوسته بومی Tauri.
 *
 * برنامه در دو حالت اجرا می‌شود:
 *  - داخل Tauri: فرمان‌های بومی (شناسه دستگاه، بررسی مجوز، trial) در دسترس‌اند.
 *  - در مرورگر (پیش‌نمایش/تست): همان API با پیاده‌سازی محلی شبیه‌سازی می‌شود تا
 *    UI بدون تغییر و بدون هیچ درخواست شبکه‌ای کار کند.
 *
 * تزریق وابستگی (`NativeBridge`) باعث می‌شود تست‌ها بتوانند پوسته را mock کنند.
 */
import type { LicenseCheck } from './license';
import type { LicenseState } from './types';

export interface NativeTrialStatus {
  /** `corrupt` = فایل وضعیت بومی هست ولی خوانا نیست (fail closed) */
  state: 'active' | 'expired' | 'clock-rollback' | 'corrupt';
  remaining_seconds: number;
  started_at: number;
  last_seen_at: number;
  /** فایل trial خراب/ناخوانا بود */
  error?: boolean;
}

export interface NativeBridge {
  available: boolean;
  /**
   * شناسه نهایی دستگاه از پوسته بومی.
   * نام `finalDeviceId` عمدی است: این مقدار از قبل هش شده و لایه UI نباید
   * دوباره هش کند (سند بازبینی §۵).
   */
  deviceIdentity(): Promise<{ finalDeviceId: string | null; source: 'hardware' | 'installation' }>;
  /** Rust مجوز را با شناسه‌ای که خودش از دستگاه می‌گیرد تطبیق می‌دهد. */
  verifyLicense(license: LicenseState): Promise<LicenseCheck>;
  /** وضعیت trial بومی (مرجع قطعی در Tauri). */
  trialStatus(): Promise<NativeTrialStatus | null>;
  /** آیا build با کلید production ساخته شده است؟ (اختیاری) */
  licenseKeyStatus?(): Promise<{ productionKey: boolean } | null>;
  /** ثبت «اکنون» به‌عنوان آخرین زمان دیده‌شده و برگرداندن وضعیت تازه */
  trialTouch(): Promise<NativeTrialStatus | null>;
}

interface TauriInvoke {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

function getTauri(): TauriInvoke | null {
  const candidate = (globalThis as unknown as { __TAURI_INTERNALS__?: { invoke?: TauriInvoke['invoke'] } }).__TAURI_INTERNALS__;
  if (candidate && typeof candidate.invoke === 'function') {
    return { invoke: candidate.invoke.bind(candidate) };
  }
  return null;
}

/** پل واقعی Tauri (فقط وقتی برنامه در پوسته بومی اجرا شود). */
export function createTauriBridge(): NativeBridge | null {
  const tauri = getTauri();
  if (!tauri) return null;

  return {
    available: true,
    async deviceIdentity() {
      const result = await tauri.invoke<{ final_device_id: string | null; source: 'hardware' | 'installation' }>('device_id');
      return { finalDeviceId: result.final_device_id, source: result.source };
    },
    async verifyLicense(license: LicenseState) {
      const result = await tauri.invoke<{ ok: boolean; reason: string }>('verify_license', {
        licenseJson: JSON.stringify(license),
      });
      return {
        ok: result.ok,
        reason: result.reason as LicenseCheck['reason'],
        expiresAt: Number.isFinite(Date.parse(license.expiresAt)) ? new Date(license.expiresAt) : null,
        customerName: license.customerName || null,
      };
    },
    async trialStatus() {
      return tauri.invoke<NativeTrialStatus>('trial_status');
    },
    async trialTouch() {
      return tauri.invoke<NativeTrialStatus>('trial_touch');
    },
    async licenseKeyStatus() {
      const result = await tauri.invoke<{ production_key: boolean }>('license_key_status');
      return { productionKey: result.production_key };
    },
  };
}

/** پل «مرورگر»: هیچ فرمان بومی ندارد؛ UI همان مسیرهای محلی را استفاده می‌کند. */
export const browserBridge: NativeBridge = {
  available: false,
  deviceIdentity: async () => ({ finalDeviceId: null, source: 'installation' }),
  verifyLicense: async () => ({
    ok: false,
    reason: 'bad-signature',
    expiresAt: null,
    customerName: null,
  }),
  trialStatus: async () => null,
  trialTouch: async () => null,
};

export function resolveNativeBridge(): NativeBridge {
  return createTauriBridge() ?? browserBridge;
}
