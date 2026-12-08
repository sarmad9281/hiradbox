/**
 * تست مجوز با امضای واقعی Ed25519 (WebCrypto/Node crypto) — موارد ۳۳ تا ۳۶.
 * کلیدها فقط در حافظه ساخته می‌شوند و هیچ کلید خصوصی‌ای در مخزن نیست.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { canonicalLicensePayload, parseLicenseFile, verifyLicense } from '../src/app/lib/license';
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
