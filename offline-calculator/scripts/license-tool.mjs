#!/usr/bin/env node
/**
 * ابزار صدور مجوز آفلاین (برای توسعه‌دهنده).
 *
 * دستورها:
 *   node scripts/license-tool.mjs keygen
 *       جفت کلید Ed25519 می‌سازد. کلید خصوصی در `.license-keys/` (gitignored)
 *       ذخیره می‌شود و کلید عمومی برای گذاشتن در build چاپ می‌شود.
 *
 *   node scripts/license-tool.mjs issue --device <ID> --customer "نام" --expires 2027-01-01 [--edition standard]
 *       فایل مجوز امضاشده در `licenses/` (gitignored) می‌نویسد.
 *
 *   node scripts/license-tool.mjs testkey
 *       جفت کلید «فقط تست» در حافظه می‌سازد و کلید عمومی آن را چاپ می‌کند
 *       (برای HIRADBOX_LICENSE_PUBLIC_KEY در تست‌ها). هیچ فایلی نمی‌نویسد.
 *
 *   node scripts/license-tool.mjs checkkey <public-key>
 *       کلید عمومی را اعتبارسنجی می‌کند (base64 دقیقاً ۳۲ بایت، نه placeholder).
 *       همان قاعده‌ای که build.rs در release اعمال می‌کند.
 *
 * کلید خصوصی هرگز چاپ نمی‌شود و در Git قرار نمی‌گیرد.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, sign, createPrivateKey, createPublicKey } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keyDir = join(root, '.license-keys');
const licenseDir = join(root, 'licenses');
const privateKeyPath = join(keyDir, 'private-key.pem');
const publicKeyPath = join(keyDir, 'public-key.txt');

const PLACEHOLDER_KEY = 'PLACEHOLDER_TEST_PUBLIC_KEY_REPLACE_ME=';

/** نویسه‌های ممنوع در فیلدهای متنی payload (مرز فیلدها نباید ابهام داشته باشد). */
// eslint-disable-next-line no-control-regex -- نویسه‌های کنترلی عمداً رد می‌شوند
const FORBIDDEN_FIELD_CHARS = /[|\r\n\u0000-\u001F\u007F]/;

/** آیا کلید عمومی base64 دقیقاً ۳۲ بایت و غیر placeholder است؟ */
function validatePublicKey(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return { ok: false, reason: 'مقدار خالی است' };
  if (trimmed === PLACEHOLDER_KEY) return { ok: false, reason: 'مقدار placeholder تست است' };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) {
    return { ok: false, reason: 'base64 استاندارد نیست (padding/نویسه نامعتبر)' };
  }
  const bytes = Buffer.from(trimmed, 'base64');
  if (bytes.length !== 32) return { ok: false, reason: `طول کلید ${bytes.length} بایت است، باید ۳۲ باشد` };
  return { ok: true };
}

function canonicalPayload(license) {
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

function base64RawPublicKey(publicKeyPem) {
  const key = createPublicKey(publicKeyPem);
  // آخرین ۳۲ بایت DER، کلید خام Ed25519 است
  const der = key.export({ type: 'spki', format: 'der' });
  return der.subarray(der.length - 32).toString('base64');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function keygen({ write = true } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  const publicBase64 = base64RawPublicKey(publicPem);

  if (write) {
    mkdirSync(keyDir, { recursive: true });
    if (existsSync(privateKeyPath)) {
      console.error('✖ کلید خصوصی از قبل وجود دارد؛ برای جلوگیری از از دست رفتن مجوزها بازنویسی نشد.');
      console.error('  اگر واقعاً کلید جدید می‌خواهید، ابتدا فایل را به‌صورت امن پشتیبان بگیرید و حذف کنید.');
      process.exit(2);
    }
    writeFileSync(privateKeyPath, privatePem, { mode: 0o600 });
    writeFileSync(publicKeyPath, publicBase64 + '\n', { mode: 0o644 });
  }
  return { privatePem, publicBase64 };
}

function issue(args) {
  const device = args.device;
  const customer = args.customer;
  const expires = args.expires;
  if (!device || !customer || !expires) {
    console.error('✖ استفاده: issue --device <ID> --customer "نام" --expires YYYY-MM-DD');
    process.exit(2);
  }
  if (!existsSync(privateKeyPath)) {
    console.error('✖ کلید خصوصی پیدا نشد. ابتدا «keygen» را اجرا کنید.');
    process.exit(2);
  }
  const unsafeFields = [
    ['customer', String(customer)],
    ['device', String(device)],
    ['edition', String(args.edition ?? 'standard')],
    ['id', String(args.id ?? '')],
  ].filter(([, value]) => FORBIDDEN_FIELD_CHARS.test(value));
  if (unsafeFields.length > 0) {
    console.error(
      `✖ این فیلدها نویسه غیرمجاز دارند (| یا newline یا نویسه کنترلی): ${unsafeFields
        .map(([name]) => name)
        .join(', ')}`,
    );
    console.error('  این نویسه‌ها مرز فیلدهای payload متعارف را مبهم می‌کنند و مجوز ساخته نمی‌شود.');
    process.exit(2);
  }

  const iso = new Date(`${expires}T23:59:59Z`);
  if (Number.isNaN(iso.getTime())) {
    console.error('✖ تاریخ پایان معتبر نیست (قالب: YYYY-MM-DD).');
    process.exit(2);
  }

  const license = {
    licenseVersion: 1,
    licenseId: args.id ?? `lic-${Date.now().toString(36)}`,
    customerName: customer,
    deviceId: device,
    issuedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    expiresAt: iso.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    edition: args.edition ?? 'standard',
    signature: '',
  };

  const privateKey = createPrivateKey(readFileSync(privateKeyPath, 'utf8'));
  const signature = sign(null, Buffer.from(canonicalPayload(license), 'utf8'), privateKey);
  license.signature = signature.toString('base64');

  mkdirSync(licenseDir, { recursive: true });
  const file = join(licenseDir, `${license.licenseId}.json`);
  writeFileSync(file, JSON.stringify(license, null, 2));
  console.log(`✓ مجوز ساخته شد: ${file}`);
  console.log(`  مشتری: ${license.customerName}`);
  console.log(`  دستگاه: ${license.deviceId}`);
  console.log(`  پایان: ${license.expiresAt}`);
  console.log('  این فایل را آفلاین به مشتری برسانید.');
}

const { command, args } = (() => {
  const [first, ...rest] = process.argv.slice(2);
  return { command: first, args: parseArgs(rest) };
})();

if (command === 'keygen') {
  const publicBase64 = keygen().publicBase64;
  console.log('✓ جفت کلید ساخته شد.');
  console.log(`  کلید خصوصی: ${privateKeyPath} (gitignored — امن پشتیبان بگیرید)`);
  console.log('  کلید عمومی برای build:');
  console.log(`  HIRADBOX_LICENSE_PUBLIC_KEY=${publicBase64}`);
  console.log('');
  console.log('  تنظیم متغیر قبل از ساخت release (بدون آن build release متوقف می‌شود):');
  console.log(`    PowerShell : $env:HIRADBOX_LICENSE_PUBLIC_KEY = "${publicBase64}"`);
  console.log(`    CMD        : set HIRADBOX_LICENSE_PUBLIC_KEY=${publicBase64}`);
  console.log(`    bash/zsh   : export HIRADBOX_LICENSE_PUBLIC_KEY=${publicBase64}`);
} else if (command === 'issue') {
  issue(args);
} else if (command === 'testkey') {
  const { publicBase64 } = keygen({ write: false });
  console.log(`HIRADBOX_LICENSE_PUBLIC_KEY=${publicBase64}`);
} else if (command === 'checkkey') {
  const result = validatePublicKey(args._?.[0] ?? process.argv[3]);
  if (!result.ok) {
    console.error(`✖ کلید عمومی معتبر نیست: ${result.reason}`);
    process.exit(2);
  }
  console.log('✓ کلید عمومی معتبر است (base64، ۳۲ بایت، غیر placeholder).');
} else {
  console.log('استفاده: node scripts/license-tool.mjs <keygen|issue|testkey|checkkey>');
  process.exit(command ? 2 : 0);
}
