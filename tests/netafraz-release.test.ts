/**
 * تست‌های release installer با failure injection (Task-003 — بخش cron):
 * netafraz/deploy/run-release.sh روی یک sandbox کپی‌شده اجرا می‌شود؛
 * هیچ تستی به فایل‌های واقعی مخزن دست نمی‌زند.
 *
 * سناریوها: قفل همزمان (۷۵)، ورودی نامعتبر (۶۴)، دانلود قطع/404/نیمه‌کاره (۶۵)，
 * archive خراب / SHA غلط / فایل امضایی غایب (۶۶)، موفقیت + حفظ config/uploads (۰)،
 * rollback (۰) — و در همهٔ شکست‌ها نسخهٔ جاری باید دست‌نخورده بماند.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const REPO_ROOT = path.resolve(__dirname, '..');
const SANDBOX = path.join(REPO_ROOT, 'tmp', 'release-sandbox');
const STAGE = path.join(REPO_ROOT, 'tmp', 'release-stage');
const SHA = 'a'.repeat(40); // sha نمونه برای نام ریشهٔ archive

function makeSandbox() {
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  fs.mkdirSync(SANDBOX, { recursive: true });
  // کپی از netafraz/ (deploy + app + public_html) — بدون دست زدن به مخزن
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/." "${SANDBOX}/"`]);
  fs.mkdirSync(path.join(SANDBOX, 'var'), { recursive: true });
  // نشانهٔ نسخهٔ جاری + config/uploads برای بررسی حفظ
  fs.writeFileSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'), 'v-current');
  fs.mkdirSync(path.join(SANDBOX, 'app/config'), { recursive: true });
  fs.writeFileSync(path.join(SANDBOX, 'app/config/config.local.php'), '<?php // local');
  fs.mkdirSync(path.join(SANDBOX, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(SANDBOX, 'uploads/keep.txt'), 'keep');
}

function makeTarballs() {
  fs.rmSync(STAGE, { recursive: true, force: true });
  const root = path.join(STAGE, `hiradbox-${SHA}`);
  fs.mkdirSync(path.join(root, 'netafraz/app'), { recursive: true });
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/app/src" "${root}/netafraz/app/src"`]);
  execFileSync('bash', ['-c', `cp -a "${REPO_ROOT}/netafraz/public_html" "${root}/netafraz/public_html"`]);
  const good = path.join(STAGE, 'good.tar.gz');
  execFileSync('tar', ['-czf', good, '-C', STAGE, `hiradbox-${SHA}`]);

  // خراب: محتوای تصادفی gzip-شکل
  const corrupt = path.join(STAGE, 'corrupt.tar.gz');
  fs.writeFileSync(corrupt, Buffer.from('this is definitely not a tarball ' + 'x'.repeat(4096)));

  // ریشه با SHA غلط
  const wrongSha = path.join(STAGE, 'wrongsha.tar.gz');
  const wrongRoot = path.join(STAGE, 'hiradbox-' + 'b'.repeat(40));
  fs.mkdirSync(path.join(wrongRoot, 'netafraz/app/src'), { recursive: true });
  fs.writeFileSync(path.join(wrongRoot, 'netafraz/app/src/bootstrap.php'), '<?php');
  execFileSync('tar', ['-czf', wrongSha, '-C', STAGE, path.basename(wrongRoot)]);

  // فایل امضایی غایب (api.php نیست)
  const missing = path.join(STAGE, 'missing.tar.gz');
  const missRoot = path.join(STAGE, `hiradbox-${SHA}-miss`);
  fs.mkdirSync(path.join(missRoot, 'netafraz/app/src'), { recursive: true });
  fs.writeFileSync(path.join(missRoot, 'netafraz/app/src/bootstrap.php'), '<?php');
  fs.mkdirSync(path.join(missRoot, 'netafraz/public_html'), { recursive: true });
  execFileSync('tar', ['-czf', missing, '-C', STAGE, path.basename(missRoot)]);

  return { good, corrupt, wrongSha, missing };
}

type RunResult = { code: number; status: any; markerIntact: boolean };
function run(args: string[], env: Record<string, string> = {}): RunResult {
  const r = spawnSync('bash', [path.join(SANDBOX, 'deploy/run-release.sh'), ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const statusPath = path.join(SANDBOX, 'var/status.json');
  let status: any = null;
  if (fs.existsSync(statusPath)) {
    try {
      status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
    } catch {
      status = 'unparsable';
    }
  }
  const marker = path.join(SANDBOX, 'app/src/__CURRENT_VERSION__');
  return { code: r.status ?? -1, status, markerIntact: fs.existsSync(marker) };
}

describe('release installer: failure injection + موفقیت/rollback', () => {
  let tarballs: { good: string; corrupt: string; wrongSha: string; missing: string };
  let mockServer: ChildProcess;
  let baseUrl: string;

  beforeAll(async () => {
    makeSandbox();
    tarballs = makeTarballs();
    // سرور mock در پروسهٔ جدا (spawnSync حلقهٔ رویداد vitest را مسدود می‌کند)
    const port = 18101 + (process.pid % 500);
    mockServer = spawn('node', [path.join(REPO_ROOT, 'tmp/mock-release-server.cjs'), String(port)], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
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
  });

  afterAll(() => {
    mockServer?.kill('SIGKILL');
    fs.rmSync(SANDBOX, { recursive: true, force: true });
    fs.rmSync(STAGE, { recursive: true, force: true });
  });

  it('قفل همزمان → کد ۷۵ و نسخهٔ جاری دست‌نخورده', () => {
    // نگه‌داشتن قفل در پروسهٔ جدا (open مستقل) تا اسکریپت با flock -n خروج ۷۵ بدهد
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
      const r = run(['REPO=owner/repo', `SHA=${SHA}`]);
      expect(r.code).toBe(75);
      expect(r.markerIntact).toBe(true);
    } finally {
      holder.kill('SIGKILL');
    }
  });

  it('ورودی نامعتبر (SHA کوتاه / REPO غایب) → کد ۶۴', () => {
    expect(run(['REPO=owner/repo', 'SHA=abc']).code).toBe(64);
    expect(run([`SHA=${SHA}`]).code).toBe(64);
    expect(run(['REPO=owner/repo', `SHA=${SHA}`, 'ARG_UNKNOWN']).code).toBe(64);
    expect(run(['REPO=owner/repo', `SHA=${SHA}`]).markerIntact).toBe(true);
  });

  it('دانلود قطع (connection refused) → کد ۶۵ + نسخه دست‌نخورده', () => {
    const r = run(['REPO=owner/repo', `SHA=${SHA}`], { RELEASE_BASE: 'http://127.0.0.1:9' });
    expect(r.code).toBe(65);
    expect(r.status?.result).toBe('download_failed');
    expect(r.markerIntact).toBe(true);
  });

  it('دانلود 404 → کد ۶۵', () => {
    const r = run(['REPO=owner/repo', `SHA=${'c'.repeat(40)}`], { RELEASE_BASE: baseUrl });
    expect(r.code).toBe(65);
    expect(r.markerIntact).toBe(true);
  });

  it('دانلود نیمه‌کاره (خیلی کوچک) → کد ۶۵', () => {
    const r = run(['REPO=tiny/repo', `SHA=${'d'.repeat(40)}`], { RELEASE_BASE: baseUrl });
    expect(r.code).toBe(65);
    expect(r.markerIntact).toBe(true);
  });

  it('archive خراب → کد ۶۶ + staging حذف', () => {
    const r = run(['REPO=owner/repo', `SHA=${SHA}`], { TARBALL: tarballs.corrupt });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('invalid_archive');
    expect(r.markerIntact).toBe(true);
    const stagingLeft = fs.existsSync(path.join(SANDBOX, 'var/deploy')) &&
      fs.readdirSync(path.join(SANDBOX, 'var/deploy')).filter((d) => d.startsWith('staging.')).length > 0;
    expect(stagingLeft).toBe(false);
  });

  it('SHA داخل archive نمی‌خواند → کد ۶۶', () => {
    const r = run(['REPO=owner/repo', `SHA=${SHA}`], { TARBALL: tarballs.wrongSha });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('sha_mismatch');
    expect(r.markerIntact).toBe(true);
  });

  it('فایل امضایی غایب (api.php) → کد ۶۶', () => {
    const r = run(['REPO=owner/repo', `SHA=${SHA}`], { TARBALL: tarballs.missing });
    expect(r.code).toBe(66);
    expect(r.status?.result).toBe('missing_signature');
    expect(r.markerIntact).toBe(true);
  });

  it('موفقیت: swap + حفظ config/uploads + status.json + نسخهٔ قبلی نگه داشته می‌شود', () => {
    const r = run(['REPO=owner/repo', `SHA=${SHA}`, 'TAG=v-test'], { TARBALL: tarballs.good });
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('ok');
    expect(r.status?.sha).toBe(SHA);
    // swap: نشانهٔ نسخهٔ قبلی رفت، محتوای جدید آمد
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'))).toBe(false);
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/bootstrap.php'))).toBe(true);
    expect(fs.existsSync(path.join(SANDBOX, 'public_html/api.php'))).toBe(true);
    // نسخهٔ قبلی نگه داشته شد
    expect(fs.existsSync(path.join(SANDBOX, 'app/src.prev/__CURRENT_VERSION__'))).toBe(true);
    // config و uploads دست‌نخورده
    expect(fs.readFileSync(path.join(SANDBOX, 'app/config/config.local.php'), 'utf8')).toContain('local');
    expect(fs.readFileSync(path.join(SANDBOX, 'uploads/keep.txt'), 'utf8')).toBe('keep');
    // لاگ deploy ثبت شد (غیرعمومی — داخل var/)
    const log = fs.readFileSync(path.join(SANDBOX, 'var/logs/deploy.log'), 'utf8');
    expect(log).toContain(`sha=${SHA}`);
  });

  it('rollback: برگشت به نسخهٔ قبلی + status', () => {
    const r = run(['--rollback']);
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('rollback_ok');
    // نشانهٔ نسخهٔ اولیه برگشت
    expect(fs.existsSync(path.join(SANDBOX, 'app/src/__CURRENT_VERSION__'))).toBe(true);
    expect(fs.readFileSync(path.join(SANDBOX, 'uploads/keep.txt'), 'utf8')).toBe('keep');
  });

  it('اجرای دوم موفق → نسخهٔ قبلی به‌روز می‌شود (بدون خرابی)', () => {
    const r = run(['REPO=owner/repo', `SHA=${SHA}`], { TARBALL: tarballs.good });
    expect(r.code).toBe(0);
    expect(r.status?.result).toBe('ok');
  });
});
