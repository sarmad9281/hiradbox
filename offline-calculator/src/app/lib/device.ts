/**
 * شناسه دستگاه برای قفل آفلاین.
 *
 * قرارداد نهایی (سند بازبینی §۵) — شناسه **دقیقاً یک بار** هش می‌شود:
 *
 *  - مسیر بومی (Tauri): Rust شناسه سخت‌افزاری خام را می‌خواند، هش می‌کند و
 *    `finalDeviceId` آماده نمایش/مجوز را برمی‌گرداند. JavaScript آن را **دیگر
 *    هش نمی‌کند** و همان مقدار را به Rust برای تطبیق مجوز می‌دهد.
 *  - داخل Tauri، Rust در نبود شناسه سخت‌افزاری نیز شناسه نصب پایدار را مدیریت
 *    می‌کند. این fallback TypeScript فقط برای پیش‌نمایش مرورگر است و
 *    installation UUID را یک بار هش می‌کند.
 *  - شناسه خام سخت‌افزاری هرگز به JavaScript نمی‌رسد.
 */
import type { LocalState } from './types';

/** پاسخ پوسته بومی: `finalDeviceId` از قبل هش‌شده است. */
export interface NativeDeviceIdentity {
  finalDeviceId: string | null;
  source: 'hardware' | 'installation';
}

/**
 * منبع شناسه بومی. خروجی آن شناسه **نهایی** است، نه خام؛ بنابراین لایه UI
 * نباید دوباره هش کند.
 */
export interface DeviceIdProvider {
  nativeIdentity(): Promise<NativeDeviceIdentity | null>;
}

/** پیش‌فرض وب: هیچ شناسه سخت‌افزاری در دسترس نیست. */
export const webDeviceIdProvider: DeviceIdProvider = {
  nativeIdentity: async () => null,
};

export type DeviceIdSource = 'hardware' | 'installation';

export interface DeviceIdentity {
  /** شناسه نهایی، هش‌شده و آماده نمایش/مجوز */
  deviceId: string;
  source: DeviceIdSource;
  /** توضیح فارسی برای نمایش در صفحه فعال‌سازی */
  sourceLabel: string;
}

/** یگانه‌سازی قالب: ۳۲ نویسه hex در هشت گروه چهارتایی (هم‌قالب با Rust) */
export function formatDeviceId(hex: string): string {
  return hex.slice(0, 32).toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
}

/** هش SHA-256 با namespace برنامه — فقط برای installation UUID استفاده می‌شود. */
export async function hashDeviceId(raw: string, namespace = 'hiradbox-offline-v1'): Promise<string> {
  const data = new TextEncoder().encode(`${namespace}:${raw}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return formatDeviceId(hex);
}

/**
 * شناسه دستگاه را تعیین می‌کند.
 *
 * ترتیب: شناسه نهایی بومی (بدون هش دوباره) → fallback مرورگر (یک بار هش).
 */
export async function resolveDeviceIdentity(
  local: LocalState,
  provider: DeviceIdProvider = webDeviceIdProvider,
): Promise<DeviceIdentity> {
  const native = await provider.nativeIdentity().catch(() => null);
  const finalId = native?.finalDeviceId?.trim();
  if (finalId) {
    return {
      deviceId: finalId,
      source: 'hardware',
      sourceLabel: 'شناسه سخت‌افزاری دستگاه (یک بار هش‌شده در پوسته بومی)',
    };
  }
  return {
    deviceId: await hashDeviceId(local.installationId),
    source: 'installation',
    sourceLabel: 'شناسه نصب این دستگاه (fallback — شناسه سخت‌افزاری در دسترس نبود)',
  };
}
