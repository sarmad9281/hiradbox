#!/usr/bin/env node

const rawBaseUrl = process.argv[2] ?? process.env.HIRADBOX_URL;

if (!rawBaseUrl) {
  console.error('Usage: node scripts/smoke-site.mjs <site-url>');
  console.error('Example: node scripts/smoke-site.mjs https://app.example.com');
  process.exit(2);
}

let baseUrl;
try {
  baseUrl = new URL(rawBaseUrl);
} catch {
  console.error('Invalid site URL. Include https:// or http://.');
  process.exit(2);
}

if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password) {
  console.error('Use an http(s) URL without embedded credentials.');
  process.exit(2);
}

baseUrl.pathname = '/';
baseUrl.search = '';
baseUrl.hash = '';

const timeoutMs = 12_000;
const origin = baseUrl.origin;
const passed = [];
const failed = [];

function resolveSiteUrl(path) {
  const url = new URL(path, `${origin}/`);
  if (url.origin !== origin) {
    throw new Error(`Refusing to request a URL outside the supplied site origin: ${url.origin}`);
  }
  return url;
}

async function get(path, accept = '*/*') {
  let url = resolveSiteUrl(path);

  // Follow only same-origin redirects so an unexpected site response cannot make
  // the smoke test request arbitrary hosts discovered in HTML or redirect headers.
  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const response = await fetch(url, {
      headers: { accept },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status < 300 || response.status >= 400) return response;

    const location = response.headers.get('location');
    if (!location) return response;

    const nextUrl = new URL(location, url);
    if (nextUrl.origin !== origin) {
      throw new Error(`Redirect from ${url.pathname} leaves the supplied site origin`);
    }
    if (redirectCount === 5) throw new Error(`Too many redirects while requesting ${path}`);
    url = nextUrl;
  }

  throw new Error(`Too many redirects while requesting ${path}`);
}

function requireOk(response, label) {
  if (!response.ok) {
    throw new Error(`${label}: HTTP ${response.status} ${response.statusText}`);
  }
}

async function readJson(response, label) {
  try {
    return await response.json();
  } catch {
    throw new Error(`${label}: expected a JSON response (HTTP ${response.status})`);
  }
}

async function checkPage(path, label) {
  const response = await get(path, 'text/html');
  requireOk(response, label);
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/html')) {
    throw new Error(`${label}: expected HTML, received ${contentType || 'no Content-Type'}`);
  }
  const html = await response.text();
  if (!html.includes('id="root"') || !html.includes('<title>هیراد باکس</title>')) {
    throw new Error(`${label}: the HiradBox application shell was not returned`);
  }
  return html;
}

async function recordCheck(label, operation) {
  try {
    await operation();
    passed.push(label);
  } catch (error) {
    failed.push({
      label,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

console.log(`HiradBox smoke test for ${origin}`);

let homepageHtml;
await recordCheck('Homepage application shell', async () => {
  homepageHtml = await checkPage('/', 'Homepage');
});

if (homepageHtml) {
  const assetPaths = [...homepageHtml.matchAll(/(?:src|href)=["']([^"']*\/assets\/[^"']+)["']/g)]
    .map((match) => match[1])
    .filter((path, index, all) => all.indexOf(path) === index);

  if (assetPaths.length === 0) {
    failed.push({ label: 'Built JavaScript/CSS assets', message: 'No /assets/ references found in index.html' });
  } else {
    for (const path of assetPaths) {
      await recordCheck(`Asset ${path}`, async () => {
        const response = await get(path);
        requireOk(response, `Asset ${path}`);
        const contentType = response.headers.get('content-type') ?? '';
        if (!/(javascript|css)/i.test(contentType)) {
          throw new Error(`unexpected Content-Type ${contentType || 'none'}`);
        }
      });
    }
  }
} else {
  failed.push({ label: 'Built JavaScript/CSS assets', message: 'Skipped because the homepage shell was unavailable' });
}

for (const path of ['/login', '/setup']) {
  await recordCheck(`SPA route ${path}`, async () => {
    await checkPage(path, `SPA route ${path}`);
  });
}

for (const [path, label] of [
  ['/manifest.webmanifest', 'PWA manifest'],
  ['/sw.js', 'Service worker'],
]) {
  await recordCheck(label, async () => {
    const response = await get(path);
    requireOk(response, label);
  });
}

await recordCheck('Worker liveness endpoint', async () => {
  const response = await get('/api/health/live', 'application/json');
  const payload = await readJson(response, 'Liveness endpoint');
  if (!response.ok || payload?.ok !== true || payload?.data?.status !== 'alive') {
    throw new Error(`expected HTTP 200 and status=alive; got HTTP ${response.status}`);
  }
});

await recordCheck('Application readiness (D1 schema and SESSION_SECRET)', async () => {
  const response = await get('/api/health', 'application/json');
  const payload = await readJson(response, 'Readiness endpoint');
  if (
    !response.ok ||
    payload?.ok !== true ||
    payload?.data?.status !== 'ok' ||
    payload?.data?.database !== 'ok' ||
    payload?.data?.authentication !== 'configured'
  ) {
    const details = payload?.data
      ? `status=${payload.data.status}, database=${payload.data.database}, authentication=${payload.data.authentication}`
      : 'no readiness details returned';
    throw new Error(`not ready or readiness contract is outdated (HTTP ${response.status}; ${details})`);
  }
});

await recordCheck('Setup status API', async () => {
  const response = await get('/api/auth/setup/status', 'application/json');
  requireOk(response, 'Setup status API');
  const payload = await readJson(response, 'Setup status API');
  if (payload?.ok !== true || typeof payload?.data?.setupRequired !== 'boolean') {
    throw new Error('unexpected response shape');
  }
});

for (const label of passed) console.log(`✓ ${label}`);
for (const check of failed) {
  const message = `${check.label}: ${check.message}`;
  console.error(`✗ ${message}`);

  // Surface the actual failing endpoint in GitHub's check annotations, where it
  // remains visible even if the Actions log archive is temporarily unavailable.
  if (process.env.GITHUB_ACTIONS === 'true') {
    const escapedMessage = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
    console.error(`::error title=Production smoke test failed::${escapedMessage}`);
  }
}

if (failed.length > 0) {
  console.error(`Smoke test failed: ${failed.length} of ${passed.length + failed.length} checks did not pass.`);
  process.exitCode = 1;
} else {
  console.log(`All ${passed.length} smoke checks passed.`);
}
