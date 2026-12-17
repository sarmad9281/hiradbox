#!/usr/bin/env node
/**
 * سرور توسعه محلی (فقط برای محیط توسعه و پیش‌نمایش)
 * - API را از Worker (از طریق wrangler dev) سرو می‌کند
 * - فایل‌های static را از Vite می‌خواند
 * - همه درخواست‌های /api را به wrangler dev پروکسی می‌کند تا مسیرها نسبی بمانند
 *
 * استفاده: npm run dev
 */
import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT ?? 5173);
const WRANGLER_PORT = Number(process.env.WRANGLER_PORT ?? 8788);

// پوشه assets باید برای wrangler وجود داشته باشد
mkdirSync(join(ROOT, 'dist', 'client'), { recursive: true });

// اعمال migration محلی در صورت نبود دیتابیس
const persistDir = join(ROOT, '.wrangler', 'state');
if (!existsSync(persistDir)) {
  mkdirSync(persistDir, { recursive: true });
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))));
    child.on('error', reject);
  });
}

console.info('[dev] applying local D1 migrations…');
try {
  await run('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local']);
} catch (error) {
  console.error('[dev] failed to apply migrations:', error instanceof Error ? error.message : error);
}

console.info(`[dev] starting wrangler dev on ${WRANGLER_PORT}…`);
const wrangler = spawn(
  'npx',
  ['wrangler', 'dev', '--port', String(WRANGLER_PORT), '--ip', '127.0.0.1', '--local'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
);

wrangler.stdout.on('data', (chunk) => process.stdout.write(`[wrangler] ${chunk}`));
wrangler.stderr.on('data', (chunk) => process.stderr.write(`[wrangler] ${chunk}`));

process.on('exit', () => wrangler.kill('SIGTERM'));
process.on('SIGINT', () => {
  wrangler.kill('SIGTERM');
  process.exit(0);
});

// فایل‌های ثابت از Vite در حالت middleware
const { createServer: createViteServer } = await import('vite');
const vite = await createViteServer({
  configFile: join(ROOT, 'vite.config.ts'),
  server: { middlewareMode: true },
  appType: 'spa',
});

let wranglerReady = false;
for (let i = 0; i < 120; i += 1) {
  try {
    const res = await fetch(`http://127.0.0.1:${WRANGLER_PORT}/api/health/live`);
    if (res.ok) {
      wranglerReady = true;
      break;
    }
  } catch {
    // هنوز آماده نیست
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

if (!wranglerReady) {
  console.error('[dev] wrangler dev did not become ready in time. Continuing anyway…');
} else {
  console.info('[dev] wrangler dev is live.');
  try {
    const readiness = await fetch(`http://127.0.0.1:${WRANGLER_PORT}/api/health`);
    if (!readiness.ok) {
      const payload = await readiness.json().catch(() => null);
      console.warn('[dev] Worker is live but application readiness is degraded:', payload?.data ?? readiness.status);
    } else {
      console.info('[dev] application readiness checks passed.');
    }
  } catch (error) {
    console.warn('[dev] unable to check application readiness:', error instanceof Error ? error.message : error);
  }
}

const server = createServer((req, res) => {
  if (req.url && req.url.startsWith('/api')) {
    const proxy = httpRequest(
      {
        host: '127.0.0.1',
        port: WRANGLER_PORT,
        path: req.url,
        method: req.method,
        // میزبان اصلی برای اعتبارسنجی Origin در Worker منتقل می‌شود
        headers: {
          ...req.headers,
          host: req.headers.host ?? `127.0.0.1:${PORT}`,
          'x-forwarded-host': req.headers.host ?? `127.0.0.1:${PORT}`,
          'x-forwarded-proto': req.headers['x-forwarded-proto'] ?? 'http',
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxy.on('error', () => {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('API server is starting, please retry in a moment.');
    });
    req.pipe(proxy);
    return;
  }
  vite.middlewares(req, res, () => {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.info(`[dev] HiradBox dev server listening on http://0.0.0.0:${PORT}`);
});

// خواندن فایل نمونه برای اطمینان از وجود .dev.vars
if (!existsSync(join(ROOT, '.dev.vars')) && existsSync(join(ROOT, '.dev.vars.example'))) {
  console.info('[dev] hint: copy .dev.vars.example to .dev.vars and set SESSION_SECRET.');
}
void readFileSync;
