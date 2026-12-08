#!/usr/bin/env node
/**
 * کپی موتور محاسبه از پروژه آنلاین به این پروژه آفلاین.
 *
 * منبع حقیقت همیشه `../src/shared/*.ts` است؛ این اسکریپت فقط کپی می‌کند تا
 * برنامه آفلاین هیچ وابستگی زمان‌اجرا به پروژه آنلاین نداشته باشد.
 * سپس خروجی را با فایل‌های موجود مقایسه می‌کند و اگر تفاوت داشت هشدار می‌دهد.
 *
 * استفاده: npm run sync-engine  (و بعد تست‌ها: npm run test)
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const sourceDir = resolve(root, '..', 'src', 'shared');
const targetDir = join(root, 'src', 'engine');

const FILES = ['pricing.ts', 'quote-engine.ts', 'jalali.ts'];

async function main() {
  if (!existsSync(sourceDir)) {
    console.error(`✖ پوشه موتور پیدا نشد: ${sourceDir}`);
    console.error('  این اسکریپت باید داخل مخزن هیراد باکس اجرا شود.');
    process.exit(1);
  }
  await mkdir(targetDir, { recursive: true });

  let changed = 0;
  for (const name of FILES) {
    const from = join(sourceDir, name);
    const to = join(targetDir, name);
    if (!existsSync(from)) {
      console.error(`✖ فایل موتور پیدا نشد: ${from}`);
      process.exit(1);
    }
    const before = existsSync(to) ? await readFile(to, 'utf8') : null;
    const next = await readFile(from, 'utf8');
    if (before === next) {
      console.log(`= ${name} بدون تغییر`);
      continue;
    }
    await copyFile(from, to);
    changed += 1;
    console.log(`+ ${name} به‌روزرسانی شد`);
  }

  console.log(
    changed === 0
      ? '✓ موتور آفلاین با پروژه آنلاین همگام است.'
      : `✓ ${changed} فایل کپی شد؛ اجرای «npm run test» را فراموش نکنید.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
