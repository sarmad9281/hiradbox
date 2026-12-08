/**
 * شناسه دستگاه برای قفل آفلاین.
 *
 * سیاست (سند §۱۴.۲):
 *  - شناسه خام سخت‌افزاری هرگز نمایش داده نمی‌شود؛ با namespace برنامه هش می‌شود.
 *  - در Tauri شناسه پایدار بومی از پوسته Rust خوانده می‌شود (بدون permission حساس).
 *  - در وب/پیش‌نمایش یا وقتی شناسه بومی در دسترس نیست، installation UUID پایدار
 *    ذخیره‌شده در حافظه محلی fallback است (این محدودیت در UI و README مستند شده).
 */
import type { LocalState } from './types';

export const HARDWARE_ID_UNAVAILABLE = 'hardware-id-unavailable';

export interface DeviceIdProvider {
  /** شناسه پایدار سخت‌افزاری/بومی؛ اگر نباشد null */
  hardwareId(): Promise<string | null>;
}

/** پیش‌فرض وب: هیچ شناسه سخت‌افزاری در دسترس نیست. */
export const webDeviceIdProvider: DeviceIdProvider = {
  hardwareId: async () => null,
};

/** پل بومی (Tauri) به‌عنوان provider؛ در مرورگر null برمی‌گردد. */
export function nativeDeviceIdProvider(
  bridge: { available: boolean; deviceId(): Promise<{ deviceId: string | null; source: 'hardware' | 'installation' }> },
): DeviceIdProvider {
  return {
    hardwareId: async () => {
      if (!bridge.available) return null;
      const result = await bridge.deviceId();
      return result.source === 'hardware' ? result.deviceId : null;
    },
  };
}

export type DeviceIdSource = 'hardware' | 'installation';

export interface DeviceIdentity {
  deviceId: string;
  source: DeviceIdSource;
  /** توضیح فارسی برای نمایش در صفحه فعال‌سازی */
  sourceLabel: string;
}

/** هش SHA-256 با namespace برنامه؛ خروجی hex کوتاه‌شده و خوانا. */
export async function hashDeviceId(raw: string, namespace = 'hiradbox-offline-v1'): Promise<string> {
  const data = new TextEncoder().encode(`${namespace}:${raw}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  // ۳۲ نویسه کافی است و مثل گروه‌های ۴تایی خوانده/کپی می‌شود
  return hex.slice(0, 32).toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
}

/**
 * شناسه دستگاه را تعیین می‌کند. اگر شناسه بومی بود از آن استفاده می‌شود،
 * در غیر این صورت installation UUID پایدار.
 */
export async function resolveDeviceIdentity(
  local: LocalState,
  provider: DeviceIdProvider = webDeviceIdProvider,
): Promise<DeviceIdentity> {
  const hardware = await provider.hardwareId().catch(() => null);
  if (hardware && hardware.trim() !== '') {
    return {
      deviceId: await hashDeviceId(hardware),
      source: 'hardware',
      sourceLabel: 'شناسه سخت‌افزاری دستگاه (هش‌شده)',
    };
  }
  return {
    deviceId: await hashDeviceId(local.installationId),
    source: 'installation',
    sourceLabel: 'شناسه نصب این دستگاه (fallback — شناسه سخت‌افزاری در دسترس نبود)',
  };
}
