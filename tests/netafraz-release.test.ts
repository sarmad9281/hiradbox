/**
 * تست‌های release installer با failure injection (Task-003 — بخش انتشار Cron):
 * (پروتکل: حذف job فقط دستی توسط مالک از DirectAdmin — bootstrap هرگز crontab را دستکاری نمی‌کند)
 * netafraz/deploy/run-release.sh روی یک sandbox کپی‌شده اجرا می‌شود؛
 * هیچ تستی به فایل‌های واقعی مخزن دست نمی‌زند.
 *
 * سناریوها:
 *   - قفل همزمان (۷۵)، ورودی نامعتبر (۶۴)
 *   - دانلود قطع/404/نیمه‌کاره (۶۵)
 *   - archive خراب / SHA غلط / فایل امضایی غایب (۶۶)
 *   - checksum: فایل .sha256 غایب (missing_checksum) یا نادرست (checksum_mismatch) → ۶۶
 *   - MANIFEST: غایب (missing_manifest) یا ناهماهنگ با فایل‌ها (manifest_mismatch) → ۶۶
 *   - دانلود موفق از URL + تأیید checksum مستقل + نصب (۰) — e2e جریان Cron
 *   - ردِ placeholder + اجبار به build واقعی Vite (۶۶) — بسته از `npm run release:package`
 *   - شکست حین swap (۶۷) با TEST_FAIL_STAGE → نسخهٔ جاری و uploads دست‌نخورده
 *   - موفقیت: assetهای واقعی نصب می‌شوند + config و public_html/uploads حفظ (۰)
 *   - rollback (۰): نسخهٔ قبلی برمی‌گردد و uploads (شامل فایل‌های بعد از انتشار) حفظ می‌شود
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..');
const SANDBOX = path.join(REPO_ROOT, 'tmp', 'release-sandbox');
const STAGE = path.join(REPO_ROOT, 'tmp', 'release-stage');
const SHA = 'a'.repeat(40); // sha نمونه برای نام ریشهٔ archive

// ---- deploy_bootstrap.php (مدل Cron یک‌باره — DirectAdmin) ----
// باینری PHP: DEPLOY_PHP یا MIGRATE_PHP یا php در PATH (در CI ubuntu پیش‌فرض هست)
const PHP_BIN = process.env.DEPLOY_PHP || process.env.MIGRATE_PHP || 'php';
function phpRuns(args: string[]): boolean {
  try {
    const r = spawnSync(PHP_BIN, args, { encoding: 'utf8', timeout: 15_000 });
    return r.status === 0;
  } catch {
    return false;
  }
}
const PHP_AVAILABLE = phpRuns(['-r', 'echo "ok";']);
const HTTPS_AVAILABLE =
  PHP_AVAILABLE &&
  phpRuns(['-r', 'exit((in_array("https", stream_get_wrappers()) || extension_loaded("curl")) ? 0 : 1);']);
const BOOTSTRAP_SRC = path.join(REPO_ROOT, 'netafraz/deploy/deploy_bootstrap.php');

type BootstrapStatus = StatusJson & { cronRemovalRequired?: boolean };
type BootResult = { code: number; status: BootstrapStatus | null; stdout: string };

/** sandbox تازه + کپی bootstrap در ریشهٔ «خانهٔ دامنه» (جایی که فرمان واقعی اجرا می‌شود) */
function freshBootstrapSandbox(): void {
  makeSandbox();
  fs.copyFileSync(BOOTSTRAP_SRC, path.join(SANDBOX, 'deploy_bootstrap.php'));
}

/** اجرای deploy_bootstrap.php مثل فرمان هاست (بدون توکن — مخزن عمومی) */
function runBootstrap(args: string[], env: Record<string, string> = {}): BootResult {
  let r: { status: number | null; stdout: string; stderr: string };
  try {
    const out = spawnSync(PHP_BIN, [path.join(SANDBOX, 'deploy_bootstrap.php'), ...args], {
      env: { ...process.env, GITHUB_TOKEN: '', ...env },
      encoding: 'utf8',
      timeout: 60_000,
    });
    r = { status: out.status, stdout: out.stdout ?? '', stderr: out.stderr ?? '' };
  } catch {
    r = { status: -1, stdout: '', stderr: 'spawn failed' };
  }
  const statusPath = path.join(SANDBOX, 'var/status.json');
  let status: BootstrapStatus | null = null;
  if (fs.existsSync(statusPath)) {
    try {
      status = JSON.parse(fs.readFileSync(statusPath, 'utf8')) as BootstrapStatus;
    } catch {
      status = null;
    }
  }
  return { code: r.status ?? -1, status, stdout: r.stdout + r.stderr };
}

type StatusJson = { result?: string; exitCode?: number; sha?: string; tag?: string; time?: string };

function makeSandbox() {
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  fs.mkdirSync(SANDBOX, { recursive: true });
  // کپی از netafraz/ (deploy + app + public_html) — بدون دست زدن به مخزن
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/." "${SANDBOX}/"`]);
  fs.mkdirSync(path.join(SANDBOX, 'var'), { recursive: true });
  // نشانهٔ نسخهٔ جاری + config برای بررسی حفظ
  fs.writeFileSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'), 'v-current');
  fs.mkdirSync(path.join(SANDBOX, 'app/config'), { recursive: true });
  fs.writeFileSync(path.join(SANDBOX, 'app/config/config.local.php'), '<?php // local');
  // uploads وب (مسیر واقعی نگهداری آپلودها در public_html/uploads)
  fs.mkdirSync(path.join(SANDBOX, 'public_html/uploads'), { recursive: true });
  fs.writeFileSync(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'), 'keep-me');
}

function makeTarballs(): { built: string; placeholder: string; corrupt: string; wrongSha: string; missing: string } {
  fs.rmSync(STAGE, { recursive: true, force: true });

  // ۱) بستهٔ واقعی: خروجی build-release.sh (Vite build + کپی dist/client)
  execFileSync('bash', [path.join(REPO_ROOT, 'netafraz/deploy/build-release.sh'), SHA], {
    cwd: REPO_ROOT,
    timeout: 240_000,
    stdio: 'pipe',
  });
  const built = path.join(REPO_ROOT, 'dist-release', `hiradbox-${SHA}.tar.gz`);
  if (!fs.existsSync(built)) throw new Error('بستهٔ build شده ساخته نشد');

  // ۲) بستهٔ placeholder: منبع خام مخزن (index.html حاوی HIRADBOX_PLACEHOLDER)
  const phRoot = path.join(STAGE, `hiradbox-${SHA}`);
  fs.mkdirSync(path.join(phRoot, 'netafraz/app'), { recursive: true });
  fs.writeFileSync(path.join(phRoot, 'pad.bin'), randomBytes(12 * 1024)); // ≥12KB برای کمینهٔ دانلود
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/app/src" "${phRoot}/netafraz/app/src"`]);
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/public_html" "${phRoot}/netafraz/public_html"`]);
  const placeholder = path.join(STAGE, 'placeholder.tar.gz');
  execFileSync('tar', ['-czf', placeholder, '-C', STAGE, `hiradbox-${SHA}`]);
  writeSidecar(placeholder);

  // ۳) خراب: محتوای تصادفی gzip-شکل
  const corrupt = path.join(STAGE, 'corrupt.tar.gz');
  // ≥12KB: حالت دانلودِ bootstrap کمینهٔ ۱۰KB دارد تا به مرحلهٔ استخراج برسد (bash: PACKAGE بدون کمینه)
  fs.writeFileSync(corrupt, Buffer.from('this is definitely not a tarball ' + 'x'.repeat(12 * 1024)));
  writeSidecar(corrupt);

  // ۴) ریشه با SHA غلط
  const wrongSha = path.join(STAGE, 'wrongsha.tar.gz');
  const wrongRoot = path.join(STAGE, 'hiradbox-' + 'b'.repeat(40));
  fs.mkdirSync(path.join(wrongRoot, 'netafraz/app/src'), { recursive: true });
  fs.writeFileSync(path.join(wrongRoot, 'netafraz/app/src/bootstrap.php'), '<?php');
  fs.writeFileSync(path.join(wrongRoot, 'pad.bin'), randomBytes(12 * 1024)); // ≥12KB برای کمینهٔ دانلود
  execFileSync('tar', ['-czf', wrongSha, '-C', STAGE, path.basename(wrongRoot)]);
  writeSidecar(wrongSha);

  // ۵) فایل امضایی غایب (api.php نیست)
  const missing = path.join(STAGE, 'missing.tar.gz');
  // ریشه باید دقیقاً hiradbox-<SHA> باشد تا به بررسی فایل امضایی برسیم (نه رد به خاطر نام)
  const missParent = path.join(STAGE, 'miss');
  fs.mkdirSync(missParent, { recursive: true });
  const missRoot = path.join(missParent, `hiradbox-${SHA}`);
  fs.mkdirSync(path.join(missRoot, 'netafraz/app/src'), { recursive: true });
  fs.writeFileSync(path.join(missRoot, 'netafraz/app/src/bootstrap.php'), '<?php');
  fs.writeFileSync(path.join(missRoot, 'pad.bin'), randomBytes(12 * 1024)); // ≥12KB برای کمینهٔ دانلود
  fs.mkdirSync(path.join(missRoot, 'netafraz/public_html'), { recursive: true });
  execFileSync('tar', ['-czf', missing, '-C', missParent, `hiradbox-${SHA}`]);
  writeSidecar(missing);

  return { built, placeholder, corrupt, wrongSha, missing };
}

type RunResult = { code: number; status: StatusJson | null; markerIntact: boolean };
function run(args: string[], env: Record<string, string> = {}): RunResult {
  const r = spawnSync('bash', [path.join(SANDBOX, 'deploy/run-release.sh'), ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const statusPath = path.join(SANDBOX, 'var/status.json');
  let status: StatusJson | null = null;
  if (fs.existsSync(statusPath)) {
    try {
      status = JSON.parse(fs.readFileSync(statusPath, 'utf8')) as StatusJson;
    } catch {
      status = null;
    }
  }
  const marker = path.join(SANDBOX, 'app/src/__CURRENT_VERSION__');
  return { code: r.status ?? -1, status, markerIntact: fs.existsSync(marker) };
}

function readIfExists(p: string): string {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

let tarballs: { built: string; placeholder: string; corrupt: string; wrongSha: string; missing: string };

/** فایل‌های «میزبان» mock: بسته + sidecar (برای دانلود URL و حالت RELEASE) */
function ensureHostFiles(): string {
  const hostDir = path.join(REPO_ROOT, 'tmp/release-mock-files');
  fs.rmSync(hostDir, { recursive: true, force: true });
  fs.mkdirSync(hostDir, { recursive: true });
  fs.copyFileSync(tarballs.built, path.join(hostDir, `hiradbox-${SHA}.tar.gz`));
  fs.copyFileSync(`${tarballs.built}.sha256`, path.join(hostDir, `hiradbox-${SHA}.tar.gz.sha256`));
  return hostDir;
}

/** کنترل رفتار mock-GitHub-API (فایل override داخل دایرکتوری میزبان) */
function setApiOverride(hostDir: string, obj: Record<string, unknown> | null): void {
  const f = path.join(hostDir, 'mock-override.json');
  if (obj === null) fs.rmSync(f, { force: true });
  else fs.writeFileSync(f, JSON.stringify(obj));
}

/** sidecar سالم برای بستهٔ دست‌کاری‌شده — تا اعتبارسنجی checksum رد شود و تست، لایهٔ خودش را بسنجد */
function writeSidecar(tarPath: string): void {
  const hash = execFileSync('sha256sum', [tarPath], { encoding: 'utf8' }).split(/\s+/)[0];
  fs.writeFileSync(`${tarPath}.sha256`, `${hash}\n`);
}

describe('release installer: failure injection + build واقعی/حفظ uploads/rollback', () => {
  let mockServer: ChildProcess;
  let baseUrl: string;

  beforeAll(async () => {
    makeSandbox();
    tarballs = makeTarballs();
    // سرور mock در پروسهٔ جدا (spawnSync حلقهٔ رویداد vitest را مسدود می‌کند)
    const port = 18101 + (process.pid % 500);
    mockServer = spawn(
      'node',
      [
        path.join(REPO_ROOT, 'tests/fixtures/mock-release-server.cjs'),
        String(port),
        path.join(REPO_ROOT, 'tmp/release-mock-files'),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('mock server start timeout')), 10_000);
      mockServer.stdout?.on('data', (d: Buffer) => {
        if (d.toString().includes('READY')) {
          clearTimeout(timer);
          resolve();
        }
      });
      mockServer.on('exit', () => reject(new Error('mock server exited early')));
    });
    baseUrl = `http://127.0.0.1:${port}`;
  }, 300_000); // build واقعی Vite داخل beforeAll

  afterAll(() => {
    mockServer?.kill('SIGKILL');
    fs.rmSync(SANDBOX, { recursive: true, force: true });
    fs.rmSync(STAGE, { recursive: true, force: true });
    fs.rmSync(path.join(REPO_ROOT, 'dist-release'), { recursive: true, force: true });
  });

  it('قفل همزمان → کد ۷۵ و نسخهٔ جاری دست‌نخورده', () => {
    fs.mkdirSync(path.join(SANDBOX, 'var/locks'), { recursive: true });
    const lockPath = path.join(SANDBOX, 'var/locks/deploy.lock');
    // نگه‌داشتن در پروسهٔ python (بدون child که fd را ارث ببرد)
    const holder = spawn('python3', [
      '-c',
      `import fcntl,os,time; fd=os.open(${JSON.stringify(lockPath)}, os.O_RDWR|os.O_CREAT); fcntl.flock(fd, fcntl.LOCK_EX); time.sleep(20)`,
    ], { stdio: 'ignore' });
    // صبر تا قفل واقعاً گرفته شود
    const deadline = Date.now() + 5_000;
    for (;;) {
      const probe = spawnSync('flock', ['-n', lockPath, 'true']);
      if (probe.status !== 0) break;
      if (Date.now() > deadline) throw new Error('lock not acquired by holder');
      spawnSync('sleep', ['0.05']);
    }
    try {
      const r = run(['SHA=' + SHA, `PACKAGE=${tarballs.built}`]);
      expect(r.code).toBe(75);
      expect(r.markerIntact).toBe(true);
    } finally {
      holder.kill('SIGKILL');
    }
  });

  it('ورودی نامعتبر (SHA کوتاه / بدون منبع بسته / آرگومان غلط) → کد ۶۴', () => {
    expect(run(['SHA=abc', `PACKAGE=${tarballs.built}`]).code).toBe(64);
    expect(run([`SHA=${SHA}`]).code).toBe(64); // بدون PACKAGE و URL
    expect(run([`SHA=${SHA}`, `PACKAGE=${tarballs.built}`, 'ARG_UNKNOWN']).code).toBe(64);
    expect(run([`SHA=${SHA}`, `PACKAGE=/nonexistent/pkg.tar.gz`]).code).toBe(65); // فایل غایب — بدون دست زدن به نسخهٔ جاری
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'))).toBe(true);
  });

  it('دانلود قطع (connection refused) → کد ۶۵ + نسخه دست‌نخورده', () => {
    const r = run([`SHA=${SHA}`, 'URL=http://127.0.0.1:9/pkg.tar.gz']);
    expect(r.code).toBe(65);
    expect(r.status?.result).toBe('download_failed');
    expect(r.markerIntact).toBe(true);
  });

  it('دانلود 404 → کد ۶۵', () => {
    const r = run([`SHA=${'c'.repeat(40)}`, `URL=${baseUrl}/owner/repo/tar.gz/${'c'.repeat(40)}`]);
    expect(r.code).toBe(65);
    expect(r.markerIntact).toBe(true);
  });

  it('دانلود نیمه‌کاره (خیلی کوچک) → کد ۶۵', () => {
    const r = run([`SHA=${'d'.repeat(40)}`, `URL=${baseUrl}/tiny/repo/tar.gz/${'d'.repeat(40)}`]);
    expect(r.code).toBe(65);
    expect(r.markerIntact).toBe(true);
  });

  it('archive خراب → کد ۶۶ + staging حذف', () => {
    const r = run([`SHA=${SHA}`, `PACKAGE=${tarballs.corrupt}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('invalid_archive');
    expect(r.markerIntact).toBe(true);
    const stagingLeft = fs.existsSync(path.join(SANDBOX, 'var/deploy')) &&
      fs.readdirSync(path.join(SANDBOX, 'var/deploy')).filter((d) => d.startsWith('staging.')).length > 0;
    expect(stagingLeft).toBe(false);
  });

  it('SHA داخل archive نمی‌خواند → کد ۶۶', () => {
    const r = run([`SHA=${SHA}`, `PACKAGE=${tarballs.wrongSha}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('sha_mismatch');
    expect(r.markerIntact).toBe(true);
  });

  it('فایل امضایی غایب (api.php) → کد ۶۶', () => {
    const r = run([`SHA=${SHA}`, `PACKAGE=${tarballs.missing}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('missing_signature');
    expect(r.markerIntact).toBe(true);
  });

  it('نصب placeholder رد می‌شود (index.html خام هرگز روی هاست نمی‌رود)', () => {
    const r = run([`SHA=${SHA}`, `PACKAGE=${tarballs.placeholder}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('placeholder_rejected');
    // نسخهٔ جاری دست‌نخورده ماند
    expect(r.markerIntact).toBe(true);
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).toContain('HIRADBOX_PLACEHOLDER');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
  });

  it('checksum غایب → کد ۶۶ (بدون .sha256 نصب نمی‌شود)', () => {
    const bare = path.join(STAGE, 'bare.tar.gz');
    fs.copyFileSync(tarballs.built, bare);
    const r = run([`SHA=${SHA}`, `PACKAGE=${bare}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('missing_checksum');
    expect(r.markerIntact).toBe(true);
  });

  it('checksum نادرست (ناهماهنگ با کانال مستقل) → کد ۶۶', () => {
    const bad = path.join(STAGE, 'badsum.tar.gz');
    fs.copyFileSync(tarballs.built, bad);
    fs.writeFileSync(`${bad}.sha256`, 'f'.repeat(64));
    const r = run([`SHA=${SHA}`, `PACKAGE=${bad}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('checksum_mismatch');
    expect(r.markerIntact).toBe(true);
  });

  it('MANIFEST غایب → کد ۶۶', () => {
    const noMf = path.join(STAGE, 'nomanifest.tar.gz');
    const xdir = path.join(STAGE, 'x-nomanifest');
    fs.rmSync(xdir, { recursive: true, force: true });
    fs.mkdirSync(xdir, { recursive: true });
    execFileSync('tar', ['-xzf', tarballs.built, '-C', xdir]);
    fs.rmSync(path.join(xdir, `hiradbox-${SHA}`, 'MANIFEST.sha256'));
    execFileSync('tar', ['-czf', noMf, '-C', xdir, `hiradbox-${SHA}`]);
    writeSidecar(noMf);
    const r = run([`SHA=${SHA}`, `PACKAGE=${noMf}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('missing_manifest');
    expect(r.markerIntact).toBe(true);
  });

  it('دستکاری فایل داخل بسته (MANIFEST ناهماهنگ) → کد ۶۶', () => {
    const tampered = path.join(STAGE, 'tampered.tar.gz');
    const xdir = path.join(STAGE, 'x-tampered');
    fs.rmSync(xdir, { recursive: true, force: true });
    fs.mkdirSync(xdir, { recursive: true });
    execFileSync('tar', ['-xzf', tarballs.built, '-C', xdir]);
    fs.appendFileSync(path.join(xdir, `hiradbox-${SHA}`, 'netafraz/app/src/bootstrap.php'), '// tampered');
    execFileSync('tar', ['-czf', tampered, '-C', xdir, `hiradbox-${SHA}`]);
    writeSidecar(tampered);
    const r = run([`SHA=${SHA}`, `PACKAGE=${tampered}`]);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('manifest_mismatch');
    expect(r.markerIntact).toBe(true);
  });

  it('شکست حین swap (after_web_prev) → کد ۶۷ + بازگردانی کامل + uploads حفظ', () => {
    const r = run([`SHA=${SHA}`, `PACKAGE=${tarballs.built}`], { TEST_FAIL_STAGE: 'after_web_prev' });
    expect(r.code).toBe(67);
    expect(r.status?.result).toBe('swap_failed');
    // هر دو نسخه به حالت قبلی برگشتند
    expect(r.markerIntact).toBe(true);
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).toContain('HIRADBOX_PLACEHOLDER');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
  });

  it('موفقیت: assetهای واقعی Vite نصب + حفظ config و public_html/uploads', () => {
    const r = run([`SHA=${SHA}`, `PACKAGE=${tarballs.built}`, 'TAG=v-test']);
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.sha).toBe(SHA);

    // دیگر placeholder نیست
    const installedIndex = readIfExists(path.join(SANDBOX, 'public_html/index.html'));
    expect(installedIndex).not.toContain('HIRADBOX_PLACEHOLDER');
    // ارجاع به asset واقعی + وجود فایل‌های js روی دیسک
    expect(installedIndex).toMatch(/assets\/[A-Za-z0-9._-]+\.js/);
    const assetsDir = path.join(SANDBOX, 'public_html/assets');
    expect(fs.existsSync(assetsDir)).toBe(true);
    const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThan(0);
    // همان فایل‌های خروجی build مخزن باید آمده باشند (محتوای واقعی، نه دست‌ساز)
    const builtAssets = fs.readdirSync(path.join(REPO_ROOT, 'dist/client/assets')).filter((f) => f.endsWith('.js'));
    expect(jsFiles.some((f) => builtAssets.includes(f))).toBe(true);

    // swap: نشانهٔ نسخهٔ قبلی رفت، محتوای جدید آمد
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'))).toBe(false);
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/bootstrap.php'))).toBe(true);
    expect(fs.existsSync(path.join(SANDBOX, 'app/src.prev/__CURRENT_VERSION__'))).toBe(true);

    // uploads حفظ شد
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    // config دست‌نخورده
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
    // لاگ deploy ثبت شد (غیرعمومی — داخل var/)
    const log = readIfExists(path.join(SANDBOX, 'var/logs/deploy.log'));
    expect(log).toContain(`sha=${SHA}`);
    expect(log).toContain('uploads');
  });

  it('rollback: برگشت نسخهٔ قبلی + حفظ uploads حتی فایل‌های بعد از انتشار', () => {
    // فایل آپلودی جدید بعد از انتشار
    fs.writeFileSync(path.join(SANDBOX, 'public_html/uploads/after-deploy.txt'), 'new-upload');

    const r = run(['--rollback']);
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('rollback_ok');
    // نسخهٔ قبلی (placeholder اولیه) برگشت — یعنی واقعاً جابه‌جایی شد
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).toContain('HIRADBOX_PLACEHOLDER');
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'))).toBe(true);
    // uploads: هم فایل اصلی، هم فایلِ بعد از انتشار باید زنده مانده باشند
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/after-deploy.txt'))).toBe('new-upload');
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
  });

  it('e2e Release: دریافت از GitHub API + تأیید digest مستقل + نصب موفق (بدون Node)', () => {
    const hostDir = ensureHostFiles();
    const r = run([`SHA=${SHA}`, 'RELEASE=sarmad9281/hiradbox', `TAG=release-${SHA}`], {
      GITHUB_API_BASE: baseUrl,
    });
    expect(r.code, `exit=${r.code}`).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.sha).toBe(SHA);
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).not.toContain('HIRADBOX_PLACEHOLDER');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    const log = readIfExists(path.join(SANDBOX, 'var/logs/deploy.log'));
    expect(log).toContain('verified against GitHub API digest');
    expect(log).toContain('manifest ok');
    setApiOverride(hostDir, null);
  });

  it('Release: digest ناهماهنگ با API (trust anchor) → کد ۶۶ + نسخه دست‌نخورده', () => {
    const hostDir = ensureHostFiles();
    setApiOverride(hostDir, { digest: 'sha256:' + '0'.repeat(64) });
    const r = run([`SHA=${SHA}`, 'RELEASE=sarmad9281/hiradbox', 'TAG=release-' + SHA], {
      GITHUB_API_BASE: baseUrl,
    });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('checksum_mismatch');
    // نصب قبلی (e2e بالا) دست‌نخورده ماند
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).not.toContain('HIRADBOX_PLACEHOLDER');
    setApiOverride(hostDir, null);
  });

  it('Release: TAG بدون SHA / tag_name ناهماهنگ → کد ۶۶', () => {
    const hostDir = ensureHostFiles();
    // TAG بدون SHA: همان ابتدا رد می‌شود
    expect(run([`SHA=${SHA}`, 'RELEASE=sarmad9281/hiradbox', 'TAG=v1.0']).code).toBe(66);
    // tag_name پاسخ API با TAG نمی‌خواند
    setApiOverride(hostDir, { tag_name: 'release-' + 'e'.repeat(40) });
    const r = run([`SHA=${SHA}`, 'RELEASE=sarmad9281/hiradbox', 'TAG=release-' + SHA], {
      GITHUB_API_BASE: baseUrl,
    });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('release_mismatch');
    setApiOverride(hostDir, null);
  });

  it('Release: digest در API نیست → کد ۶۶ (بدون trust anchor نصب نمی‌شود)', () => {
    const hostDir = ensureHostFiles();
    setApiOverride(hostDir, { omit_digest: true });
    const r = run([`SHA=${SHA}`, 'RELEASE=sarmad9281/hiradbox', 'TAG=release-' + SHA], {
      GITHUB_API_BASE: baseUrl,
    });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('digest_unavailable');
    setApiOverride(hostDir, null);
  });

  it('Release: asset غایب در release → کد ۶۶', () => {
    const hostDir = ensureHostFiles();
    setApiOverride(hostDir, { omit_asset: true });
    const r = run([`SHA=${SHA}`, 'RELEASE=sarmad9281/hiradbox', 'TAG=release-' + SHA], {
      GITHUB_API_BASE: baseUrl,
    });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('asset_missing');
    setApiOverride(hostDir, null);
  });

  it('Release: rollback پس از نصب release → برگشت نسخهٔ قبلی', () => {
    const r = run(['--rollback']);
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('rollback_ok');
    // نسخهٔ قبل از اولین نصب release (placeholder) برگشت
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).toContain('HIRADBOX_PLACEHOLDER');
  });

  it('e2e Cron: دانلود از URL + تأیید .sha256 مستقل + نصب موفق', () => {
    // شبیه‌سازی جریان واقعی: بسته + sidecar روی «میزبان» (mock با آرگومان دایرکتوری)
    ensureHostFiles();

    const r = run([`SHA=${SHA}`, `URL=RELEASE_BASE/files/hiradbox-${SHA}.tar.gz`, 'TAG=v-url'], {
      RELEASE_BASE: baseUrl,
    });
    expect(r.code, `exit=${r.code}`).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.sha).toBe(SHA);
    // نصب واقعی شد (دیگر placeholder نیست) و uploads حفظ شد
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).not.toContain('HIRADBOX_PLACEHOLDER');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
    const log = readIfExists(path.join(SANDBOX, 'var/logs/deploy.log'));
    expect(log).toContain('checksum ok');
    expect(log).toContain('manifest ok');
  });

  // ================= deploy_bootstrap.php — مدل Cron یک‌باره (DirectAdmin) =================
  // فرمان واقعی هاست: /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php
  // (بدون آرگومان — SHA از deploy_target.json؛ بدون Bash، بدون توکن، بدون افزونهٔ خاص)

  it.skipIf(!PHP_AVAILABLE)('bootstrap: --check پیش‌نیازها + ورودی نامعتبر → ۶۴', () => {
    freshBootstrapSandbox();
    ensureHostFiles();

    const chk = spawnSync(PHP_BIN, [path.join(SANDBOX, 'deploy_bootstrap.php'), '--check'], {
      encoding: 'utf8',
      timeout: 15_000,
    });
    const out = (chk.stdout ?? '') + (chk.stderr ?? '');
    expect(out).toContain('ext-json');
    expect(out).toContain('ext-zlib');
    expect(out).toContain('HTTPS');
    // آمادگی کامل = exit 0؛ PHP بدون دسترسی HTTPS (این sandbox) باید صادقانه NOT READY بدهد
    expect(chk.status).toBe(HTTPS_AVAILABLE ? 0 : 1);
    expect(out).toContain(HTTPS_AVAILABLE ? 'RESULT: READY' : 'NOT READY');

    // بدون آرگومان و بدون deploy_target.json → ۶۴
    const noTarget = runBootstrap([]);
    expect(noTarget.code).toBe(64);
    expect(noTarget.status?.result).toBe('usage');
    // SHA نامعتبر → ۶۴
    expect(runBootstrap(['SHA=xyz']).code).toBe(64);
    // آرگومان غلط → ۶۴
    expect(runBootstrap(['FOO=1']).code).toBe(64);
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap e2e: نصب از GitHub Release + status غیرعمومی + --status', () => {
    const r = runBootstrap([`SHA=${SHA}`, `TAG=release-${SHA}`, 'RELEASE=sarmad9281/hiradbox'], {
      GITHUB_API_BASE: baseUrl,
    });
    expect(r.code, `exit=${r.code}`).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.sha).toBe(SHA);

    // status.json بیرون از public_html (غیرعمومی) ثبت شد
    expect(fs.existsSync(path.join(SANDBOX, 'var/status.json'))).toBe(true);
    expect(fs.existsSync(path.join(SANDBOX, 'public_html/var'))).toBe(false);

    // محتوای نصب‌شده: asset واقعی، نه placeholder؛ uploads و config حفظ شدند
    const idx = readIfExists(path.join(SANDBOX, 'public_html/index.html'));
    expect(idx).not.toContain('HIRADBOX_PLACEHOLDER');
    expect(idx).toMatch(/assets\/[A-Za-z0-9._-]+\.js/);
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
    const log = readIfExists(path.join(SANDBOX, 'var/logs/deploy.log'));
    expect(log).toContain('verified against GitHub API digest');
    expect(log).toContain('manifest ok');

    // --status همان فایل را چاپ می‌کند (راهنمای مالک بعد از Cron)
    const st = spawnSync(PHP_BIN, [path.join(SANDBOX, 'deploy_bootstrap.php'), '--status'], {
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(st.stdout).toContain('"result":"ok"');
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: idempotent — نصب تکراری همان SHA بدون شبکه', () => {
    const hostDir = ensureHostFiles();
    // اگر دوباره دانلود/اعتبارسنجی شود این override باعث ۶۶ می‌شود → پس بدون شبکه است
    setApiOverride(hostDir, { omit_digest: true });
    const r = runBootstrap([`SHA=${SHA}`], { GITHUB_API_BASE: baseUrl });
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('already_installed');
    setApiOverride(hostDir, null);
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: فرمان بدون آرگومان (deploy_target.json) — فرمان واقعی هاست', () => {
    ensureHostFiles();
    fs.writeFileSync(
      path.join(SANDBOX, 'deploy_target.json'),
      JSON.stringify({ sha: SHA, repo: 'sarmad9281/hiradbox' }),
    );
    const r = runBootstrap(['--force'], { GITHUB_API_BASE: baseUrl }); // --force چون قبلاً نصب شده
    expect(r.code, `exit=${r.code}`).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.sha).toBe(SHA);
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: شکست‌های trust anchor/metadata → ۶۶ + نسخه دست‌نخورده', () => {
    const hostDir = ensureHostFiles();
    const untouched = () => {
      expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).not.toContain('HIRADBOX_PLACEHOLDER');
      expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
      expect(fs.existsSync(path.join(SANDBOX, 'app/src/bootstrap.php'))).toBe(true);
    };

    // --force لازم است: بدون آن idempotency (نصب قبلی همین SHA) قبل از شبکه تمام می‌شود
    setApiOverride(hostDir, { digest: 'sha256:' + '0'.repeat(64) });
    let r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('checksum_mismatch');
    untouched();

    setApiOverride(hostDir, { omit_digest: true });
    r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('digest_unavailable');
    untouched();

    setApiOverride(hostDir, { omit_asset: true });
    r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('asset_missing');
    untouched();

    setApiOverride(hostDir, { tag_name: 'release-' + 'e'.repeat(40) });
    r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('release_mismatch');
    untouched();

    // TAG بدون SHA — قبل از شبکه رد می‌شود ( --force بی‌اثر است چون TAG-چک مقدم است)
    r = runBootstrap([`SHA=${SHA}`, 'TAG=v1.0', '--force']);
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('release_mismatch');
    untouched();

    setApiOverride(hostDir, null);
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: ماتریس اعتبارسنجی بسته (خراب/ریشه/placeholder/امضا/manifest) → ۶۶', () => {
    expect(fs.existsSync(path.join(SANDBOX, 'deploy_bootstrap.php')), 'bootstrap file at matrix start').toBe(true);
    const hostDir = ensureHostFiles();
    // دستکاری MANIFEST: کپی از بسته سالم + تغییر فایل امضاشده
    const tampered = path.join(STAGE, 'bs-tampered.tar.gz');
    const xdir = path.join(STAGE, 'bs-x-tampered');
    fs.rmSync(xdir, { recursive: true, force: true });
    fs.mkdirSync(xdir, { recursive: true });
    execFileSync('tar', ['-xzf', tarballs.built, '-C', xdir]);
    fs.appendFileSync(path.join(xdir, `hiradbox-${SHA}`, 'netafraz/app/src/bootstrap.php'), '// tampered');
    execFileSync('tar', ['-czf', tampered, '-C', xdir, `hiradbox-${SHA}`]);

    const cases: Array<{ file: string; result: string }> = [
      { file: tarballs.corrupt, result: 'invalid_archive' },
      { file: tarballs.wrongSha, result: 'sha_mismatch' },
      { file: tarballs.missing, result: 'missing_signature' },
      { file: tarballs.placeholder, result: 'placeholder_rejected' },
      { file: tampered, result: 'manifest_mismatch' },
    ];
    for (const c of cases) {
      // mock digest را از خودِ فایل می‌سازد → پس از checksum همیشه به اعتبارسنجی می‌رسیم
      fs.copyFileSync(c.file, path.join(hostDir, `hiradbox-${SHA}.tar.gz`));
      const r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl });
      expect(r.code, `${c.result} → exit=${r.code} out=${JSON.stringify(r.stdout)}`).toBe(66);
      expect(r.status?.result).toBe(c.result);
      // نسخهٔ نصب‌شده در هر حالت دست‌نخورده ماند
      expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).not.toContain('HIRADBOX_PLACEHOLDER');
      expect(fs.existsSync(path.join(SANDBOX, 'app/src/bootstrap.php'))).toBe(true);
      expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    }
    ensureHostFiles(); // بازگردانی بستهٔ سالم برای تست‌های بعدی
  });

  it.skipIf(!PHP_AVAILABLE || !HTTPS_AVAILABLE)(
    'bootstrap: API گیت‌هاب واقعی (https، بدون توکن) → ۴۰۴ = release_lookup_failed',
    () => {
      // فقط خواندن metadata از مخزن عمومی — هیچ نصب/دانلودی در کار نیست
      const r = runBootstrap(['SHA=' + 'f'.repeat(40)], { GITHUB_API_BASE: 'https://api.github.com' });
      expect(r.code).toBe(65);
      expect(r.status?.result).toBe('release_lookup_failed');
    },
  );

  it.skipIf(!PHP_AVAILABLE)('bootstrap: قفل همزمان → ۷۵ و status قبلی دست‌نخورده', () => {
    const lockPath = path.join(SANDBOX, 'var/locks/deploy.lock');
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    const statusPath = path.join(SANDBOX, 'var/status.json');
    const statusBefore = readIfExists(statusPath);
    const holder = spawn(
      'python3',
      [
        '-c',
        `import fcntl,os,time; fd=os.open(${JSON.stringify(lockPath)}, os.O_RDWR|os.O_CREAT); fcntl.flock(fd, fcntl.LOCK_EX); time.sleep(20)`,
      ],
      { stdio: 'ignore' },
    );
    const deadline = Date.now() + 5_000;
    for (;;) {
      const probe = spawnSync('flock', ['-n', lockPath, 'true']);
      if (probe.status !== 0) break;
      if (Date.now() > deadline) throw new Error('lock not acquired by holder');
      spawnSync('sleep', ['0.05']);
    }
    try {
      const r = runBootstrap([`SHA=${SHA}`], { GITHUB_API_BASE: baseUrl });
      expect(r.code).toBe(75);
      // قفل هیچ statusی را بازنویسی نمی‌کند (هم‌ارز با run-release.sh)
      expect(readIfExists(statusPath)).toBe(statusBefore);
    } finally {
      holder.kill('SIGKILL');
    }
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: شکست حین swap (after_web_prev) → ۶۷ + بازگردانی کامل', () => {
    expect(fs.existsSync(path.join(SANDBOX, 'deploy_bootstrap.php')), 'bootstrap file at swap start').toBe(true);
    const r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl, TEST_FAIL_STAGE: 'after_web_prev' });
    expect(r.code, `out=${JSON.stringify(r.stdout)}`).toBe(67);
    expect(r.status?.result).toBe('swap_failed');
    // نسخهٔ قبل از این تست (نصب‌شده) کامل برگشت
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/bootstrap.php'))).toBe(true);
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).not.toContain('HIRADBOX_PLACEHOLDER');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
  });

  it('bootstrap: کد هرگز به crontab دست نمی‌زند — ممنوعیت ایستا در کل سورس', () => {
    // سورس (نه کپی sandbox) — تضمین دائمیِ بازبینی مالک: PHP نباید فایل‌های cron را بنویسد
    const src = fs.readFileSync(BOOTSTRAP_SRC, 'utf8');
    expect(src).not.toContain('attemptCronRemoval');
    expect(src).not.toContain('DEPLOY_CRONTAB_FILE');
    expect(src).not.toContain('/var/spool');
    expect(src).not.toContain('cronRemoved'); // فقط cronRemovalRequired مجاز است
    // هیچ file_put_contents/fopen روی مسیری حاوی «cron»
    const offenders = src
      .split('\n')
      .filter((l) => /(file_put_contents|fopen)\s*\(/.test(l) && /cron/i.test(l));
    expect(offenders).toEqual([]);
    // سازوکار جایگزین موجود است: ثبت فلگ + راهنمای حذف دستی
    expect(src).toContain('cronRemovalRequired');
    expect(src).toContain('cronRemovalGuidance');
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: هرگز crontab واقعی/خطوط دیگر را حذف نمی‌کند — فقط status + راهنمای دستی', () => {
    const hostDir = ensureHostFiles();
    const cronFile = path.join(SANDBOX, 'fake-crontab');
    // نگهبان: خط bootstrap مالک + خطوط کاملاً بی‌ربط + خط دیگر حاوی نام اسکریپت
    const sentinel = [
      '* * * * * /usr/local/bin/php /home/u/domains/d.test/deploy_bootstrap.php',
      '0 3 * * * /usr/local/bin/backup.sh',
      '*/15 * * * * /usr/local/bin/php /home/u/domains/d.test/deploy_bootstrap.php --status',
      '5 4 * * 0 /opt/other/cleanup.sh',
    ].join('\n') + '\n';
    const hash = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
    const before = hash(sentinel);
    const writeCron = () => fs.writeFileSync(cronFile, sentinel);
    const expectUntouched = (stage: string) => {
      const raw = fs.readFileSync(cronFile);
      expect(hash(raw), `${stage}: crontab باید byte-to-byte دست‌نخورده بماند`).toBe(before);
    };

    // ۱) خطا (digest ناهماهنگ) → فایل دست‌نخورده؛ فلگ حذف در status نیست
    writeCron();
    setApiOverride(hostDir, { digest: 'sha256:' + '0'.repeat(64) });
    let r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl, DEPLOY_CRONTAB_FILE: cronFile });
    expect(r.code).toBe(66);
    expectUntouched('failure');
    expect(r.status?.cronRemovalRequired).toBeUndefined();

    // ۲) موفقیت → فقط cronRemovalRequired=true + راهنمای حذف دستی؛ فایل دست‌نخورده
    setApiOverride(hostDir, null);
    writeCron();
    r = runBootstrap([`SHA=${SHA}`, '--force'], { GITHUB_API_BASE: baseUrl, DEPLOY_CRONTAB_FILE: cronFile });
    expect(r.code, `exit=${r.code} out=${JSON.stringify(r.stdout)}`).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.cronRemovalRequired).toBe(true);
    expect(r.stdout).toContain('DirectAdmin');
    expect(r.stdout).toContain('cronRemovalRequired=true');
    expectUntouched('success');

    // ۳) اجرای دوباره با همان SHA → idempotent/bی‌اثر؛ باز هم فقط راهنما؛ فایل دست‌نخورده
    r = runBootstrap([`SHA=${SHA}`], { GITHUB_API_BASE: baseUrl, DEPLOY_CRONTAB_FILE: cronFile });
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('already_installed');
    expect(r.status?.cronRemovalRequired).toBe(true);
    expect(r.stdout).toContain('DirectAdmin');
    expectUntouched('idempotent');

    // ۴) حتی با env خالی (بدون هیچ hook) هم کد به فایل دست نمی‌زند
    writeCron();
    r = runBootstrap([`SHA=${SHA}`], { GITHUB_API_BASE: baseUrl });
    expect(r.code).toBe(0);
    expectUntouched('no-env');
    setApiOverride(hostDir, null);
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap: rollback بدون نسخهٔ قبلی → ۷۸', () => {
    freshBootstrapSandbox();
    const r = runBootstrap(['--rollback']);
    expect(r.code).toBe(78);
    expect(r.status?.result).toBe('rollback_failed');
  });

  it.skipIf(!PHP_AVAILABLE)('bootstrap e2e rollback: برگشت + حفظ uploads حتی بعد از انتشار', () => {
    freshBootstrapSandbox();
    ensureHostFiles();
    let r = runBootstrap([`SHA=${SHA}`], { GITHUB_API_BASE: baseUrl });
    expect(r.code, `exit=${r.code}`).toBe(0);
    expect(r.status?.result).toBe('ok');

    // فایل آپلودی جدید بعد از انتشار
    fs.writeFileSync(path.join(SANDBOX, 'public_html/uploads/after-deploy.txt'), 'new-upload');

    r = runBootstrap(['--rollback']);
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('rollback_ok');
    // نسخهٔ قبلی (placeholder اولیه) برگشت
    expect(readIfExists(path.join(SANDBOX, 'public_html/index.html'))).toContain('HIRADBOX_PLACEHOLDER');
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'))).toBe(true);
    // uploads: هم فایل اصلی، هم فایل بعد از انتشار زنده ماندند
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/user-upload.txt'))).toBe('keep-me');
    expect(readIfExists(path.join(SANDBOX, 'public_html/uploads/after-deploy.txt'))).toBe('new-upload');
    expect(readIfExists(path.join(SANDBOX, 'app/config/config.local.php'))).toContain('local');
    expect(fs.existsSync(path.join(SANDBOX, 'var/status.json'))).toBe(true);
  });
});
