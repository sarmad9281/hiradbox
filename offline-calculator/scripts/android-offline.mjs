#!/usr/bin/env node
/**
 * آماده‌سازی پروژه اندروید برای اجرای کاملاً آفلاین.
 *
 * دستور `tauri android init` یک مانیفست پیش‌فرض می‌سازد که مجوز اینترنت دارد.
 * این برنامه هیچ درخواست شبکه‌ای ندارد، پس آن مجوز باید حذف شود؛ در این حالت
 * سیستم‌عامل اندروید هر تلاش شبکه‌ای را در سطح سیستم مسدود می‌کند.
 *
 * استفاده (پس از `npm run tauri android init`):
 *   node scripts/android-offline.mjs
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = join(root, 'src-tauri', 'gen', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

if (!existsSync(manifest)) {
  console.error('✖ مانیفست اندروید پیدا نشد:', manifest);
  console.error('  ابتدا «npm run tauri android init» را اجرا کنید.');
  process.exit(1);
}

const before = readFileSync(manifest, 'utf8');
const internetLine = /^[ \t]*<uses-permission[^>]*android\.permission\.INTERNET[^>]*\/>[ \t]*\r?\n/gm;

if (!internetLine.test(before)) {
  console.log('= مجوز اینترنت در مانیفست نیست؛ چیزی برای تغییر نبود.');
  process.exit(0);
}

writeFileSync(manifest, before.replace(internetLine, ''));
console.log('✓ مجوز android.permission.INTERNET از مانیفست حذف شد.');
console.log('  بررسی: grep -c INTERNET', manifest);
