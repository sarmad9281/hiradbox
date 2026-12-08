/**
 * نگهبان‌های آفلاین‌بودن و چیدمان موبایل (موارد ۳۸ و ۴۰ سند §۱۷).
 *
 * این تست‌ها به‌جای اجرای شبکه، سورس را می‌کاوند: هر API شبکه‌ای، هر آدرس
 * بیرونی و هر عرض ثابت بزرگ‌تر از نمایشگر موبایل باید همین‌جا شکست بخورد.
 * بررسی چشمی موبایل در مرورگر انجام شده و در گزارش پایان کار ثبت است.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const root = resolve(__dirname, '..');
const srcDir = join(root, 'src');

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectFiles(full, out);
    } else if (['.ts', '.tsx', '.css'].includes(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

const files = collectFiles(srcDir).map((path) => ({
  path: path.slice(root.length + 1),
  text: readFileSync(path, 'utf8'),
}));

/** شبکه در کد اجرایی (نه در توضیحات) */
const NETWORK_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: 'fetch(', pattern: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { name: 'WebSocket', pattern: /\bWebSocket\b/ },
  { name: 'EventSource', pattern: /\bEventSource\b/ },
  { name: 'navigator.sendBeacon', pattern: /sendBeacon\s*\(/ },
  { name: 'import از http', pattern: /from\s+['"]https?:\/\// },
  { name: 'axios/SDK آنلاین', pattern: /require\(['"](axios|node-fetch)/ },
];

describe('آفلاین‌بودن (مورد ۳۸)', () => {
  it('هیچ API شبکه‌ای در سورس فرانت‌اند نیست', () => {
    const hits: string[] = [];
    for (const file of files) {
      for (const { name, pattern } of NETWORK_PATTERNS) {
        if (pattern.test(file.text)) hits.push(`${file.path}: ${name}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('هیچ آدرس بیرونی (http/https) در استایل یا کد نیست', () => {
    const hits = files
      .filter((file) => /url\(\s*['"]?https?:/i.test(file.text) || /src=['"]https?:/i.test(file.text))
      .map((file) => file.path);
    expect(hits).toEqual([]);
  });

  it('CSP در index.html و tauri.conf.json شبکه را کامل می‌بندد', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("default-src 'self'");

    const conf = JSON.parse(readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')) as {
      app: { security: { csp: string } };
    };
    expect(conf.app.security.csp).toContain("connect-src 'none'");
    expect(conf.app.security.csp).toContain("default-src 'self'");
  });

  it('پیکربندی Tauri هیچ افزونه/مجوز شبکه‌ای ندارد', () => {
    const capabilities = readFileSync(join(root, 'src-tauri', 'capabilities', 'default.json'), 'utf8');
    expect(capabilities).toContain('core:default');
    expect(capabilities).not.toMatch(/http|shell|updater|network/i);

    const cargo = readFileSync(join(root, 'src-tauri', 'Cargo.toml'), 'utf8');
    expect(cargo).not.toMatch(/reqwest|hyper|ureq|tauri-plugin-http/i);
  });

  it('اسکریپت حذف مجوز INTERNET اندروید وجود دارد', () => {
    const script = readFileSync(join(root, 'scripts', 'android-offline.mjs'), 'utf8');
    expect(script).toContain('android.permission.INTERNET');
  });
});

describe('رابط موبایل (مورد ۴۰)', () => {
  it('viewport برای عرض دستگاه تنظیم شده است', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    expect(html).toMatch(/name="viewport"[^>]*width=device-width/);
  });

  it('هیچ عرض ثابت بزرگ‌تر از ۴۳۰ پیکسل در چیدمان عناصر نیست', () => {
    const offenders: string[] = [];
    for (const file of files.filter((item) => item.path.endsWith('.css'))) {
      // شرط‌های @media عرض صفحه‌اند، نه عرض عنصر؛ حذف می‌شوند
      const withoutMedia = file.text.replace(/@media[^{]+\{/g, '{');
      const matches = withoutMedia.matchAll(/(?:^|[^-\w])(min-width|width)\s*:\s*(\d+)px/g);
      for (const match of matches) {
        const value = Number(match[2]);
        if (value > 430) offenders.push(`${file.path}: ${match[1]}: ${value}px`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('ستون‌های شبکه در موبایل سرریز نمی‌کنند', () => {
    const css = readFileSync(join(srcDir, 'styles', 'app.css'), 'utf8');
    const declared = css.match(/grid-template-columns:[^;]+;/g) ?? [];
    const broken = declared.filter((rule) => {
      const fixed = Number(rule.match(/minmax\((\d+)px/)?.[1] ?? 0);
      return rule.includes('fr') && fixed > 430;
    });
    expect(broken).toEqual([]);
    // ستون‌های نسبی باید یا auto-fit باشند یا minmax(0, …) تا محتوا سرریز نکند
    const flexible = declared.filter((rule) => rule.includes('fr') && !rule.includes('auto-fit') && !rule.includes('auto-fill'));
    const unsafe = flexible.filter((rule) => !rule.includes('minmax(0'));
    expect(unsafe).toEqual([]);
  });

  it('جدول‌ها و بلوک‌های کد در موبایل اسکرول کنترل‌شده دارند', () => {
    const css = readFileSync(join(srcDir, 'styles', 'app.css'), 'utf8');
    expect(css).toMatch(/@media/);
    expect(css).not.toMatch(/body\s*\{[^}]*overflow-x:\s*scroll/);
  });
});

describe('دروازه بارگذاری و بررسی خودکار مجوز (اصلاح ۱ و ۲)', () => {
  const appSource = readFileSync(join(srcDir, 'app', 'App.tsx'), 'utf8');

  it('App از نشست دسترسی استفاده می‌کند، نه منطق تکراری داخلی', () => {
    expect(appSource).toContain('createAccessSession');
    expect(appSource).toContain('session.start()');
    // وضعیت loading باید هر دو بخش را بپوشاند
    expect(appSource).toMatch(/loading \|\| !state\.access/);
    expect(appSource).toContain('در حال بررسی وضعیت دوره آزمایشی و مجوز…');
  });

  it('بازبینی هنگام focus/resume بسته می‌شود و timer در نشست مدیریت می‌گردد', () => {
    expect(appSource).toContain("window.addEventListener('focus'");
    expect(appSource).toContain('visibilitychange');
    expect(appSource).toContain('session.refresh()');
    const sessionSource = readFileSync(join(srcDir, 'app', 'lib', 'session.ts'), 'utf8');
    expect(sessionSource).toContain('cancelTimer');
    expect(sessionSource).toContain('setInterval');
  });

  it('محاسبه‌گر و پنل پشت قفل غیرفعال می‌شوند', () => {
    expect(appSource).toContain('disabled={loading || locked}');
  });

  it('نشست، trial بومی را مرجع می‌گیرد و fail-closed دارد', () => {
    const sessionSource = readFileSync(join(srcDir, 'app', 'lib', 'session.ts'), 'utf8');
    expect(sessionSource).toContain('applyNativeTrial');
    expect(sessionSource).toContain('trial-unavailable');
    expect(sessionSource).toContain('isCorruptNativeTrial');
  });
});

describe('مرجع بومی شناسه دستگاه برای مجوز', () => {
  const rustSource = readFileSync(join(root, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  const nativeBridgeSource = readFileSync(join(srcDir, 'app', 'lib', 'native.ts'), 'utf8');

  it('فرمان Rust شناسه قابل‌اعتماد را خودش می‌سازد', () => {
    expect(rustSource).toContain('authoritative_device_id(&app)');
    expect(rustSource).toContain('let (native_device_id, _)');
    expect(rustSource).not.toMatch(/fn verify_license\([^)]*device_id\s*:/s);
  });

  it('WebView هنگام verify شناسه دستگاه ارسال نمی‌کند', () => {
    const invocation = nativeBridgeSource.match(/invoke<[^>]+>\('verify_license',[\s\S]*?\n\s*\}\);/)?.[0] ?? '';
    expect(invocation).toContain('licenseJson');
    expect(invocation).not.toContain('deviceId');
  });
});
