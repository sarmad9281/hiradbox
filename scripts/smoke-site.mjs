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

// The liveness route and the `authentication` readiness field exist only after the
// health-route update is published. Until then they are reported as "not published"
// instead of failing: a branch check must never require capability the live site
// does not have yet (TASK-001 §6).
const skipped = [];

await recordCheck('Worker liveness endpoint', async () => {
  const response = await get('/api/health/live', 'application/json');
  if (response.status === 404) {
    skipped.push('Worker liveness endpoint: /api/health/live is not published on this deployment yet');
    return;
  }
  const payload = await readJson(response, 'Liveness endpoint');
  if (!response.ok || payload?.ok !== true || payload?.data?.status !== 'alive') {
    throw new Error(`expected HTTP 200 and status=alive; got HTTP ${response.status}`);
  }
});

await recordCheck('Application readiness (D1 schema and SESSION_SECRET)', async () => {
  const response = await get('/api/health', 'application/json');
  const payload = await readJson(response, 'Readiness endpoint');
  const data = payload?.data;
  if (!response.ok || payload?.ok !== true || data?.status !== 'ok' || data?.database !== 'ok') {
    const details = data ? `status=${data.status}, database=${data.database}` : 'no readiness details returned';
    throw new Error(`not ready (HTTP ${response.status}; ${details})`);
  }
  if (!('authentication' in data)) {
    skipped.push('Application readiness: `authentication` field not published on this deployment yet');
    return;
  }
  if (data.authentication !== 'configured') {
    throw new Error(`authentication=${data.authentication}`);
  }
});

// The published sw.js must be the current (post-fix) script: the pre-fix version
// cached the shell and deleted caches it did not own. Serving it would mean the
// production branch content was never published (TASK-001 §2/§4).
await recordCheck('Published service worker is the current version', async () => {
  const response = await get('/sw.js');
  requireOk(response, 'Service worker body');
  const body = await response.text();
  if (body.includes('SHELL_ASSETS')) {
    throw new Error('live /sw.js is the pre-fix shell-caching version: production content is stale');
  }
  if (!body.includes('hiradbox-shell-')) {
    throw new Error('live /sw.js does not contain the current cache-retirement logic');
  }
});

// Cache headers for the page and the service worker: the deployment must not let
// browsers keep a stale HTML shell or a stale sw.js (TASK-001 §3).
await recordCheck('Cache headers for / and /sw.js', async () => {
  for (const path of ['/', '/sw.js']) {
    const response = await get(path, path === '/' ? 'text/html' : '*/*');
    requireOk(response, `Cache headers ${path}`);
    const cacheControl = (response.headers.get('cache-control') ?? '').toLowerCase();
    if (!cacheControl.includes('no-cache') && !cacheControl.includes('no-store')) {
      throw new Error(`${path} must be no-cache/no-store, got "${cacheControl || 'none'}"`);
    }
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
if (process.env.REQUIRE_VERSION_MATCH === "true" || process.env.CHECK_WORKER === "true") {
  for (const message of skipped) failed.push({ label: "Required Worker check", message });
}
for (const note of skipped) console.log(`ℹ️ ${note}`);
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
  console.log(
    `All ${passed.length} smoke checks passed.${skipped.length ? ` ${skipped.length} capability check(s) not published yet (reported, not failed).` : ''}`,
  );
}
