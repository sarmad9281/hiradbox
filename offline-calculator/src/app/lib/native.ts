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
  state: 'active' | 'expired' | 'clock-rollback';
  remaining_seconds: number;
  started_at: number;
  last_seen_at: number;
}

export interface NativeBridge {
  available: boolean;
  deviceId(): Promise<{ deviceId: string | null; source: 'hardware' | 'installation' }>;
  verifyLicense(license: LicenseState, deviceId: string): Promise<LicenseCheck>;
  trialStatus(): Promise<NativeTrialStatus | null>;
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
    async deviceId() {
      const result = await tauri.invoke<{ device_id: string | null; source: 'hardware' | 'installation' }>('device_id');
      return { deviceId: result.device_id, source: result.source };
    },
    async verifyLicense(license: LicenseState, deviceId: string) {
      const result = await tauri.invoke<{ ok: boolean; reason: string }>('verify_license', {
        licenseJson: JSON.stringify(license),
        deviceId,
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
  };
}

/** پل «مرورگر»: هیچ فرمان بومی ندارد؛ UI همان مسیرهای محلی را استفاده می‌کند. */
export const browserBridge: NativeBridge = {
  available: false,
  deviceId: async () => ({ deviceId: null, source: 'installation' }),
  verifyLicense: async () => ({
    ok: false,
    reason: 'bad-signature',
    expiresAt: null,
    customerName: null,
  }),
  trialStatus: async () => null,
};

export function resolveNativeBridge(): NativeBridge {
  return createTauriBridge() ?? browserBridge;
}
