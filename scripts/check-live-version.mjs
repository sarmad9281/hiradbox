#!/usr/bin/env node
/**
 * تطبیق شناسه نسخه منتشرشده با build محلی (TASK-001 §6).
 *
 * روش (دو لایه): (۱) نام فایل‌های هش‌دارشدهٔ `/assets/*` صفحهٔ زنده در برابر
 * `dist/client` محلی؛ (۲) هش SHA-256 خودِ `index.html` (پوستهٔ HTML) چون تغییرهایی
 * مثل اسکریپت بوت خارج از نمودار ماژول‌ها فقط در همین فایل عوض می‌شوند و هش
 * assetها را جابه‌جا نمی‌کنند. تطبیق کامل = هر دو لایه برابرند. `/sw.js` (بدون
 * هش) هم به‌صورت افزایشی با `public/sw.js` مقایسه می‌شود.
 *
 * استفاده:
 *   node scripts/check-live-version.mjs <site-url> [--wait-minutes N]
 *
 * خروجی: صفر = تطبیق تأیید شد؛ ۱ = تطبیق نشد یا در مهلت مقرر حاصل نشد («تأیید نشده»).
 */
const args = process.argv.slice(2);
const waitIndex = args.indexOf('--wait-minutes');
const waitMinutes = waitIndex >= 0 ? Number(args[waitIndex + 1]) : 0;
const rawBaseUrl = args.find((arg) => !arg.startsWith('--') && arg !== String(waitMinutes));

if (!rawBaseUrl || !Number.isFinite(waitMinutes) || waitMinutes < 0) {
  console.error('Usage: node scripts/check-live-version.mjs <site-url> [--wait-minutes N]');
  process.exit(2);
}

let baseUrl;
try {
  baseUrl = new URL(rawBaseUrl);
} catch {
  console.error('Invalid site URL. Include https:// or http://.');
  process.exit(2);
}
baseUrl.pathname = '/';
baseUrl.search = '';
baseUrl.hash = '';

const { readFile } = await import('node:fs/promises');
const { createHash } = await import('node:crypto');
const { join } = await import('node:path');

const LOCAL_DIST = join(process.cwd(), 'dist', 'client');
const LOCAL_SW = join(process.cwd(), 'public', 'sw.js');
const POLL_MS = 30_000;
const FETCH_TIMEOUT_MS = 15_000;

function extractAssets(html) {
  return [...html.matchAll(/(?:src|href)=["']([^"']*\/assets\/[^"']+)["']/g)]
    .map((match) => match[1])
    .filter((path, index, all) => all.indexOf(path) === index)
    .sort();
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/** نتیجه را به‌صورت annotation در GitHub Actions ثبت می‌کند تا بدون دسترسی به لاگ قابل خواندن باشد. */
function emitNotice(message) {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const escaped = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::notice title=Live version check::${escaped}`);
}

async function fetchText(path) {
  const url = new URL(path, baseUrl);
  if (url.origin !== baseUrl.origin) throw new Error(`refusing cross-origin URL: ${url.origin}`);
  const response = await fetch(url, {
    headers: { accept: '*/*' },
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GET ${path} -> HTTP ${response.status}`);
  return { text: await response.text(), response };
}

let localIndex;
let localAssets;
let localIndexHash;
let localSwHash;
try {
  localIndex = await readFile(join(LOCAL_DIST, 'index.html'), 'utf8');
  localAssets = extractAssets(localIndex);
  localIndexHash = sha256(Buffer.from(localIndex, 'utf8'));
  localSwHash = sha256(await readFile(LOCAL_SW));
} catch (error) {
  console.error(`Cannot read local build in ${LOCAL_DIST} (run \`npm run build\` first): ${error.message}`);
  process.exit(2);
}
if (localAssets.length === 0) {
  console.error('Local index.html references no /assets/ files; is the build complete?');
  process.exit(2);
}

const deadline = Date.now() + waitMinutes * 60_000;
let attempt = 0;
let lastError = 'not attempted';

for (;;) {
  attempt += 1;
  try {
    const live = await fetchText('/');
    const liveAssets = extractAssets(live.text);
    const assetsMatch =
      liveAssets.length > 0 && liveAssets.length === localAssets.length &&
      liveAssets.every((asset, index) => asset === localAssets[index]);
    const liveIndexHash = sha256(Buffer.from(live.text, 'utf8'));
    const shellMatch = liveIndexHash === localIndexHash;

    let swNote = '';
    let swMatch = null;
    try {
      const liveSw = await fetchText('/sw.js');
      const liveSwHash = sha256(liveSw.text);
      swMatch = liveSwHash === localSwHash;
      swNote = swMatch ? 'sw.js identical' : 'sw.js DIFFERS (informational: sw.js may be unchanged across commits)';
    } catch (error) {
      swNote = `sw.js not compared: ${error.message}`;
    }

    console.log(
      `Attempt ${attempt}: assets ${assetsMatch ? 'match' : 'DIFFER'} (${liveAssets.length} live / ${localAssets.length} local), ` +
        `index.html shell ${shellMatch ? 'match' : 'DIFFER'} (live=${liveIndexHash.slice(0, 12)}… local=${localIndexHash.slice(0, 12)}…)`,
    );
    emitNotice(
      `assets=${assetsMatch ? 'match' : 'differ'}; shell=${shellMatch ? 'match' : 'differ'}; ` +
        `liveAssets=${liveAssets.length}; localAssets=${localAssets.length}`,
    );

    if (assetsMatch && shellMatch) {
      console.log(`✓ Version match confirmed: live site serves this commit's build (${localAssets.length} asset files + identical HTML shell).`);
      console.log(`  ${swNote}`);
      process.exit(0);
    }
    const onlyLive = liveAssets.filter((asset) => !localAssets.includes(asset));
    const onlyLocal = localAssets.filter((asset) => !liveAssets.includes(asset));
    const parts = [];
    if (!assetsMatch) parts.push(`assets differ (only-live: ${onlyLive.join(', ') || '-'}; only-local: ${onlyLocal.join(', ') || '-'})`);
    if (!shellMatch) parts.push('HTML shell differs (index-only changes such as the boot script are not in asset names)');
    lastError = parts.join(' | ');
    console.log(`✗ ${lastError}`);
    if (swMatch === false) console.log(`  ${swNote}`);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    console.log(`✗ attempt ${attempt} failed: ${lastError}`);
  }

  if (Date.now() >= deadline) break;
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
}

console.error(
  waitMinutes > 0
    ? `VERSION NOT CONFIRMED within ${waitMinutes} minute(s): ${lastError}`
    : `VERSION MISMATCH: ${lastError}`,
);
console.error('Status: تأیید نشده — live site does not serve this build (yet).');
process.exit(1);
