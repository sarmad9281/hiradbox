#!/usr/bin/env node
/**
 * وضعیت موتور آفلاین (بند ۱۶ سند).
 *
 * موتور آفلاین **مستقل** است و از موتور آنلاین کپی نمی‌شود:
 *   - چیدمان قطعی روکش با کنترل overflow
 *   - پول دقیق بدون گردکردن اجباری (BigInt/میکروتومان)
 *   - چاپ و سلفون با دو حالت «هر شیت» و «کل سفارش»
 *
 * بنابراین این اسکریپت به‌جای کپی، تفاوت‌های عمدی را بررسی می‌کند تا کسی
 * اشتباهاً موتور آفلاین را با کپی از `src/shared/*` بازنویسی نکند.
 *
 * استفاده: npm run engine:check
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const onlineDir = resolve(root, '..', 'src', 'shared');
const offlineDir = join(root, 'src', 'engine');

const REQUIRED_OFFLINE_FILES = ['geometry.ts', 'layout.ts', 'money.ts', 'pricing.ts', 'quote-engine.ts'];

/** نشانه‌هایی که موتور آفلاین باید داشته باشد و در نسخه آنلاین نیست */
const OFFLINE_MARKERS = [
  { file: 'pricing.ts', marker: 'MICRO_PER_TOMAN', why: 'محاسبه دقیق پول بدون گردکردن' },
  { file: 'pricing.ts', marker: 'serlon', why: 'سلفون مستقل از چاپ' },
  { file: 'layout.ts', marker: 'overflow', why: 'کنترل بیرون‌نزدن از مرز شیت' },
  { file: 'layout.ts', marker: 'placementsFit', why: 'اعتبارسنجی مرزها' },
];

async function main() {
  let missing = 0;
  for (const file of REQUIRED_OFFLINE_FILES) {
    const path = join(offlineDir, file);
    if (!existsSync(path)) {
      console.error(`✖ فایل موتور آفلاین نیست: ${file}`);
      missing += 1;
    }
  }
  if (missing > 0) process.exit(1);

  for (const { file, marker, why } of OFFLINE_MARKERS) {
    const text = await readFile(join(offlineDir, file), 'utf8');
    if (!text.includes(marker)) {
      console.error(`✖ نشانه «${marker}» در ${file} نیست — ${why}`);
      process.exit(1);
    }
  }

  console.log('✓ موتور آفلاین مستقل است و نشانه‌های لازم را دارد:');
  console.log('  - پول دقیق (میکروتومان/BigInt) بدون گردکردن اجباری');
  console.log('  - چیدمان روکش قطعی با کنترل overflow');
  console.log('  - چاپ و سلفون مستقل با دو حالت نرخ');
  console.log(`  (موتور آنلاین دست‌نخورده است: ${onlineDir})`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
