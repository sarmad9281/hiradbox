import { randomHex, timingSafeEqual, toHex } from './util';

/**
 * رمزها با PBKDF2-SHA256 و salt مستقل ذخیره می‌شوند.
 * هرگز رمز plaintext ذخیره یا log نمی‌شود.
 */
const KEY_LENGTH_BITS = 256;
// Cloudflare Workers WebCrypto caps PBKDF2 at 100,000 iterations.
// Stored iteration counts are still honored when verifying existing hashes.
const DEFAULT_ITERATIONS = 100_000;
const MIN_ITERATIONS = 100_000;

const encoder = new TextEncoder();

export interface PasswordHash {
  hash: string;
  salt: string;
  iterations: number;
}

export async function hashPassword(
  password: string,
  options: { iterations?: number; salt?: string } = {},
): Promise<PasswordHash> {
  const iterations = Math.max(MIN_ITERATIONS, options.iterations ?? DEFAULT_ITERATIONS);
  const salt = options.salt ?? randomHex(16);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations, hash: 'SHA-256' },
    keyMaterial,
    KEY_LENGTH_BITS,
  );
  return { hash: toHex(bits), salt, iterations };
}

export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  const derived = await hashPassword(password, { iterations: stored.iterations, salt: stored.salt });
  return timingSafeEqual(derived.hash, stored.hash);
}

export interface PasswordPolicyResult {
  ok: boolean;
  message?: string;
}

export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  if (typeof password !== 'string' || password.length < 8) {
    return { ok: false, message: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' };
  }
  if (password.length > 200) {
    return { ok: false, message: 'رمز عبور بیش از حد بلند است.' };
  }
  if (!/[A-Za-z\u0600-\u06FF]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, message: 'رمز عبور باید شامل حرف و عدد باشد.' };
  }
  return { ok: true };
}
