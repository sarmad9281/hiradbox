/**
 * تست‌های release installer با failure injection (Task-003 — بخش cron):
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
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..');
const SANDBOX = path.join(REPO_ROOT, 'tmp', 'release-sandbox');
const STAGE = path.join(REPO_ROOT, 'tmp', 'release-stage');
const SHA = 'a'.repeat(40); // sha نمونه برای نام ریشهٔ archive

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
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/app/src" "${phRoot}/netafraz/app/src"`]);
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/public_html" "${phRoot}/netafraz/public_html"`]);
  const placeholder = path.join(STAGE, 'placeholder.tar.gz');
  execFileSync('tar', ['-czf', placeholder, '-C', STAGE, `hiradbox-${SHA}`]);
  writeSidecar(placeholder);

  // ۳) خراب: محتوای تصادفی gzip-شکل
  const corrupt = path.join(STAGE, 'corrupt.tar.gz');
  fs.writeFileSync(corrupt, Buffer.from('this is definitely not a tarball ' + 'x'.repeat(4096)));
  writeSidecar(corrupt);

  // ۴) ریشه با SHA غلط
  const wrongSha = path.join(STAGE, 'wrongsha.tar.gz');
  const wrongRoot = path.join(STAGE, 'hiradbox-' + 'b'.repeat(40));
  fs.mkdirSync(path.join(wrongRoot, 'netafraz/app/src'), { recursive: true });
  fs.writeFileSync(path.join(wrongRoot, 'netafraz/app/src/bootstrap.php'), '<?php');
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
});
