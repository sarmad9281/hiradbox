#!/usr/bin/env node
/**
 * بررسی ساده و وابستگی‌صفر برای پروژه آفلاین.
 *
 * چون نصب eslint در محیط آفلاین مطلوب نیست، این اسکریپت معیارهای حداقلی و
 * قابل اعتماد را بررسی می‌کند:
 *  - نبود API شبکه‌ای در سورس production
 *  - نبود dangerouslySetInnerHTML
 *  - نبود آدرس http(s) بیرونی در index.html و CSS
 *  - نبود console.log در سورس برنامه (console.warn/error مجاز)
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const targets = ['src', 'index.html'];

const FORBIDDEN = [
  { pattern: /\bfetch\s*\(/, label: 'fetch()' },
  { pattern: /new\s+XMLHttpRequest/, label: 'XMLHttpRequest' },
  { pattern: /new\s+WebSocket/, label: 'WebSocket' },
  { pattern: /sendBeacon/, label: 'sendBeacon' },
  { pattern: /new\s+EventSource/, label: 'EventSource' },
  { pattern: /dangerouslySetInnerHTML/, label: 'dangerouslySetInnerHTML' },
  { pattern: /console\.log\s*\(/, label: 'console.log' },
  { pattern: /https?:\/\/(?!www\.w3\.org)[a-z0-9.-]+/i, label: 'external URL' },
];

const ALLOW = [
  // توضیحات مستندات که آدرس را فقط ذکر می‌کنند (نه درخواست)
  /docs\./i,
  /react\.dev/,
  /rustup\.rs/,
  /registry\.npmjs\.org/,
];

async function collect(path) {
  const entries = await readdir(path, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', 'tests'].includes(entry.name)) continue;
      files.push(...(await collect(full)));
    } else if (['.ts', '.tsx', '.css', '.html'].includes(extname(entry.name))) {
      files.push(full);
    }
  }
  return files;
}

const problems = [];
for (const target of targets) {
  const full = join(root, target);
  const files = target.endsWith('.html') ? [full] : await collect(full);
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    text.split('\n').forEach((line, index) => {
      if (ALLOW.some((re) => re.test(line))) return;
      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(line)) {
          problems.push(`${file.replace(root, '')}:${index + 1} → ${rule.label}`);
        }
      }
    });
  }
}

if (problems.length > 0) {
  console.error('✖ موارد غیرمجاز پیدا شد:');
  for (const problem of problems) console.error('  ' + problem);
  process.exit(1);
}
console.log('✓ بررسی lint آفلاین: هیچ API شبکه‌ای، innerHTML خطرناک یا آدرس بیرونی پیدا نشد.');
