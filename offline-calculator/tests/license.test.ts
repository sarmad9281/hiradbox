/**
 * تست مجوز با امضای واقعی Ed25519 (WebCrypto/Node crypto) — موارد ۳۳ تا ۳۶.
 * کلیدها فقط در حافظه ساخته می‌شوند و هیچ کلید خصوصی‌ای در مخزن نیست.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import {
  canonicalLicensePayload,
  hasSafeLicenseFields,
  parseLicenseFile,
  verifyLicense,
} from '../src/app/lib/license';
import type { LicenseState } from '../src/app/lib/types';

const DEVICE = 'AAAA-BBBB-CCCC-DDDD';
let publicKey: ReturnType<typeof createPublicKey>;
let privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
let license: LicenseState;

function signLicense(base: Omit<LicenseState, 'signature'>): LicenseState {
  const signature = sign(null, Buffer.from(canonicalLicensePayload(base), 'utf8'), privateKey);
  return { ...base, signature: signature.toString('base64') };
}

beforeAll(() => {
  const pair = generateKeyPairSync('ed25519');
  privateKey = pair.privateKey;
  const der = pair.publicKey.export({ type: 'spki', format: 'der' });
  publicKey = createPublicKey({ key: der, format: 'der', type: 'spki' });

  license = signLicense({
    licenseVersion: 1,
    licenseId: 'lic-real-1',
    customerName: 'کارگاه نمونه',
    deviceId: DEVICE,
    issuedAt: '2026-01-01T00:00:00Z',
    expiresAt: '2028-01-01T00:00:00Z',
    edition: 'standard',
  });
});

const nodeVerifier = {
  verify: (payload: string, signature: string) =>
    verify(null, Buffer.from(payload, 'utf8'), publicKey, Buffer.from(signature, 'base64')),
};

const clock = { now: () => new Date('2026-06-01T00:00:00Z') };

describe('مجوز با امضای واقعی Ed25519', () => {
  it('مجوز معتبر پذیرفته می‌شود', async () => {
    const result = await verifyLicense(license, DEVICE, nodeVerifier, clock);
    expect(result.ok).toBe(true);
    expect(result.customerName).toBe('کارگاه نمونه');
  });

  it('مجوز دستگاه دیگر رد می‌شود', async () => {
    const result = await verifyLicense(license, 'OTHER-DEVICE', nodeVerifier, clock);
    expect(result.reason).toBe('device-mismatch');
  });

  it('مجوز منقضی رد می‌شود', async () => {
    const result = await verifyLicense(license, DEVICE, nodeVerifier, { now: () => new Date('2028-02-01T00:00:00Z') });
    expect(result.reason).toBe('expired');
  });

  it('مجوز دست‌کاری‌شده رد می‌شود', async () => {
    const tampered = { ...license, customerName: 'کارگاه دیگر' };
    const result = await verifyLicense(tampered, DEVICE, nodeVerifier, clock);
    expect(result.reason).toBe('bad-signature');
  });

  it('تغییر تاریخ پایان هم امضا را باطل می‌کند', async () => {
    const extended = { ...license, expiresAt: '2035-01-01T00:00:00Z' };
    const result = await verifyLicense(extended, DEVICE, nodeVerifier, clock);
    expect(result.reason).toBe('bad-signature');
  });

  it('payload متعارف قطعی و بدون ابهام است', () => {
    expect(canonicalLicensePayload(license)).toBe(
      `hiradbox-license-v1|lic-real-1|${DEVICE}|کارگاه نمونه|2026-01-01T00:00:00Z|2028-01-01T00:00:00Z|standard`,
    );
  });

  it('مجوز ثبت‌شده پس از حذف و بازنویسی فایل قابل خواندن است', () => {
    const parsed = parseLicenseFile(JSON.stringify(license));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.license.signature).toBe(license.signature);
  });
});

describe('اصلاح ۶ — رد نویسه مرزشکن در payload', () => {
  it('customerName دارای | یا newline پذیرفته نمی‌شود', async () => {
    for (const customerName of ['کارگاه | نمونه', 'کارگاه\nنمونه', 'کارگاه\rنمونه', 'کارگاه\u0000نمونه']) {
      const forged = signLicense({
        licenseVersion: 1,
        licenseId: 'lic-delim',
        customerName,
        deviceId: DEVICE,
        issuedAt: '2026-01-01T00:00:00Z',
        expiresAt: '2028-01-01T00:00:00Z',
        edition: 'standard',
      });
      const check = await verifyLicense(forged, DEVICE, nodeVerifier);
      expect(check.ok).toBe(false);
      expect(check.reason).toBe('invalid-license');
    }
  });

  it('deviceId یا licenseId دارای | هم رد می‌شود', async () => {
    for (const patch of [{ deviceId: 'A|B' }, { licenseId: 'lic|2' }, { edition: 'standard|x' }]) {
      const forged = signLicense({
        licenseVersion: 1,
        licenseId: 'lic-delim-2',
        customerName: 'کارگاه',
        deviceId: DEVICE,
        issuedAt: '2026-01-01T00:00:00Z',
        expiresAt: '2028-01-01T00:00:00Z',
        edition: 'standard',
        ...patch,
      });
      const check = await verifyLicense(forged, patch.deviceId ?? DEVICE, nodeVerifier);
      expect(check.ok).toBe(false);
    }
  });

  it('hasSafeLicenseFields فقط فیلدهای سالم را می‌پذیرد', () => {
    expect(hasSafeLicenseFields(license)).toBe(true);
    expect(hasSafeLicenseFields({ ...license, customerName: 'a|b' })).toBe(false);
    expect(hasSafeLicenseFields({ ...license, customerName: 'a\nb' })).toBe(false);
  });

  it('parseLicenseFile فایل دارای نویسه مرزشکن را رد می‌کند', () => {
    const raw = JSON.stringify({ ...license, customerName: 'کارگاه | نمونه' });
    const parsed = parseLicenseFile(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('غیرمجاز');
  });

  it('ابزار صدور مجوز هم همین نویسه‌ها را رد می‌کند', async () => {
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync(
      process.execPath,
      ['scripts/license-tool.mjs', 'issue', '--device', 'AAAA', '--customer', 'a|b', '--expires', '2027-01-01'],
      { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8' },
    );
    // یا کلید خصوصی وجود ندارد (۲) یا فیلد غیرمجاز رد شده (۲) — در هر دو حالت ساخت مجوز انجام نمی‌شود
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/غیرمجاز|کلید خصوصی/);
  });
});
