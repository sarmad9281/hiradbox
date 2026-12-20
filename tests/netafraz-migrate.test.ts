/**
 * تست‌های ایمنی انتقال D1 → MariaDB (بازبینی دوم — بند۱):
 * netafraz/tools/import-d1.php روی دیتابیس‌های «آزمایشی موقت» (migtest_*) اجرا می‌شود؛
 * هرگز روی دیتابیس واقعی/محصول اجرا نمی‌شود و هیچ رمزی در فایل نیست.
 *
 * سناریوها (در همه باید دادهٔ قبلی حفظ شود وقتی انتظار می‌رود):
 *   ۱) مسیر خالی/سالم: تعداد برابر + شناسه‌ها + فارسی + ستون generated
 *   ۲) فایل مفقود → توقف، بدون هیچ تغییری (نه جدول خالی تلقی شدن)
 *   ۳) JSON خراب → توقف، بدون تغییر
 *   ۴) خطای درج در میانه (کلید تکراری) → staging پاک می‌شود، دادهٔ قبلی دست‌نخورده
 *   ۵) دیتابیس غیرخالی بدون --force-nonempty → توقف با کد ۶۸، بدون تغییر؛ با فلگ → موفق
 *   ۶) dry-run: اعتبارسنجی کامل (حتی فایل مفقود) و صفر نوشتن
 *   ۷) --rollback: بازگردانی کامل به وضعیت قبل از import
 *
 * پیش‌نیاز اجرا: MIGRATE_TEST=1 + دیتابیس MySQL/MariaDB آزمایشی (در CI: service mariadb).
 * بدون env: skip صادقانه.
 */
import { describe, expect, it, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..');
const ENABLED = process.env.MIGRATE_TEST === '1';
const DB_HOST = process.env.MIGRATE_DB_HOST ?? '127.0.0.1';
const DB_PORT = process.env.MIGRATE_DB_PORT ?? '3306';
const DB_USER = process.env.MIGRATE_DB_USER ?? 'root';
const DB_PASS = process.env.MIGRATE_DB_PASS ?? '';
const MYSQL_CLIENT = process.env.MIGRATE_MYSQL_CLIENT ?? 'mysql';
const PHP_BIN =
  process.env.MIGRATE_PHP ??
  (fs.existsSync('/home/user/hiradbox/tmp/toolchain/prefix/php/bin/php')
    ? '/home/user/hiradbox/tmp/toolchain/prefix/php/bin/php'
    : 'php');

const FIXTURES = path.join(REPO_ROOT, 'tests/fixtures/d1-export');
const MIGRATIONS = ['0001_initial_schema.sql', '0002_seed_settings.sql', '0003_primary_account_permissions.sql', '0004_order_pricing.sql']
  .map((f) => path.join(REPO_ROOT, 'migrations-mariadb', f));
const IMPORTER = path.join(REPO_ROOT, 'netafraz/tools/import-d1.php');
const WORK = path.join(REPO_ROOT, 'tmp/migrate-test');
const TABLES = ['customers', 'board_rates', 'cover_rates', 'users', 'counters', 'app_settings', 'quotes', 'quote_snapshots', 'audit_logs'];

function clientEnv(): Record<string, string> {
  const env: Record<string, string> = { ...process.env, MYSQL_PWD: DB_PASS };
  return env;
}

function sql(db: string, statement: string): string {
  const r = spawnSync(
    MYSQL_CLIENT,
    ['-h', DB_HOST, '-P', DB_PORT, '-u', DB_USER, '--default-character-set=utf8mb4', '-D', db, '-N', '-e', statement],
    { encoding: 'utf8', env: clientEnv(), timeout: 30_000 },
  );
  if (r.status !== 0) {
    throw new Error(`sql failed (${db}): ${r.stderr || r.stdout}`);
  }
  return r.stdout.trim();
}

function createCaseDb(db: string): void {
  // همیشه از صفر — مهاجرت‌ها روی جدول موجود تکرارپذیر نیستند (ALTER)
  sql('mysql', `DROP DATABASE IF EXISTS \`${db}\``);
  sql('mysql', `CREATE DATABASE \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`);
  for (const mig of MIGRATIONS) {
    const r = spawnSync(
      MYSQL_CLIENT,
      ['-h', DB_HOST, '-P', DB_PORT, '-u', DB_USER, '--default-character-set=utf8mb4', '-D', db],
      { input: fs.readFileSync(mig), encoding: 'utf8', env: clientEnv(), timeout: 60_000 },
    );
    if (r.status !== 0) throw new Error(`migration ${mig} failed: ${r.stderr || r.stdout}`);
  }
}

function writeConfig(db: string): string {
  fs.mkdirSync(WORK, { recursive: true });
  const p = path.join(WORK, `${db}.config.php`);
  const pass = DB_PASS.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  fs.writeFileSync(
    p,
    `<?php return ['db' => ['host' => '${DB_HOST}', 'port' => ${DB_PORT}, 'name' => '${db}', 'user' => '${DB_USER}', 'password' => '${pass}']];\n`,
  );
  return p;
}

type RunResult = { code: number; out: string };
function runImport(args: string[]): RunResult {
  const r = spawnSync(PHP_BIN, [IMPORTER, ...args], { encoding: 'utf8', timeout: 60_000 });
  return { code: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function importInto(db: string, dir: string, extra: string[] = []): RunResult {
  return runImport([`--dir=${dir}`, `--config=${writeConfig(db)}`, ...extra]);
}

/** کپی fixtureها به پوشهٔ کاری؛ حذف/خراب کردن فایل‌ها برعهدهٔ تست */
function freshFixtureDir(name: string, mutate?: (dir: string) => void): string {
  const dir = path.join(WORK, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(FIXTURES, dir, { recursive: true });
  mutate?.(dir);
  return dir;
}

function counts(db: string): Record<string, number> {
  const expr = TABLES.map((t) => `'${t}',(SELECT COUNT(*) FROM \`${t}\`)`).join(',');
  const out = sql(db, `SELECT JSON_OBJECT(${expr})`);
  return JSON.parse(out) as Record<string, number>;
}

/** نشانگر دادهٔ قبلی — جدول‌های بدون FK */
function seedMarker(db: string): void {
  sql(db, `INSERT INTO counters (name, value) VALUES ('preexisting_marker', 42)`);
  sql(db, `INSERT INTO app_settings (\`key\`, value, updated_at) VALUES ('preexisting_marker', 'قبلی', '2020-01-01T00:00:00.000Z')`);
}

/** جدول‌هایی که اثرانگشت schema باید شامل شود (۹ جدول مهاجرت + sessions که FK به users دارد) */
const SCHEMA_TABLES = [...TABLES, 'sessions'];
/**
 * اثرانگشت schema بدون خطوط FK: ستون‌ها/نوع/CHECK/index/PK/UNIQUE عیناً مقایسه می‌شوند.
 * خطوط `CONSTRAINT fk_* FOREIGN KEY` حذف می‌شوند چون ترتیب افزودنِ مجددشان پس از
 * بازسازی ممکن است با ترتیب فایل مهاجرت فرق کند — جزئیات خودِ FKها با fkFingerprint جدا مقایسه می‌شود.
 */
function schemaFingerprint(db: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of SCHEMA_TABLES) {
    // خروجی mysql حروف \n لترال دارد (نه newline واقعی) — اول تبدیل
    const create = (sql(db, `SHOW CREATE TABLE \`${t}\``).split('\t').pop() ?? '').replace(/\\n/g, '\n');
    const rest: string[] = [];
    const indexes: string[] = [];
    for (const line of create.split('\n')) {
      // خطوط FK حذف (ترتیب افزودن ممکن است فرق کند — جزئیات با fkFingerprint)؛
      // خطوط index جدا و مرتب می‌شوند (ترتیب نمایش تضمین نیست، مجموعه باید برابر باشد)
      if (/^\s+CONSTRAINT `fk_/.test(line)) continue;
      if (/^\s+(PRIMARY KEY|UNIQUE KEY|KEY) /.test(line)) indexes.push(line.trim().replace(/,$/, ''));
      else rest.push(line.replace(/,\s*$/, ''));
    }
    out[t] = `${rest.join('\n')}\n-- indexes --\n${indexes.sort().join('\n')}`;
  }
  return out;
}

/** اثرانگشت دقیق FKها (نام، ستون‌ها، والد، ON DELETE/UPDATE) — برای پیام خطای شفاف‌تر */
function fkFingerprint(db: string): string {
  return sql(
    db,
    `SELECT kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.REFERENCED_TABLE_NAME,
            kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE
     FROM information_schema.KEY_COLUMN_USAGE kcu
     JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
       ON rc.CONSTRAINT_SCHEMA=kcu.CONSTRAINT_SCHEMA AND rc.TABLE_NAME=kcu.TABLE_NAME AND rc.CONSTRAINT_NAME=kcu.CONSTRAINT_NAME
     WHERE kcu.TABLE_SCHEMA='${db}' AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
       AND kcu.TABLE_NAME IN (${SCHEMA_TABLES.map((t) => `'${t}'`).join(',')})
     ORDER BY kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION`,
  );
}

function markerIntact(db: string): boolean {
  return (
    sql(db, `SELECT COUNT(*) FROM counters WHERE name='preexisting_marker'`) === '1' &&
    sql(db, `SELECT COUNT(*) FROM app_settings WHERE \`key\`='preexisting_marker'`) === '1'
  );
}

function noLeftoverTables(db: string): boolean {
  const names = sql(db, `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='${db}' AND (TABLE_NAME LIKE 'mig\\_stage\\_%' OR TABLE_NAME LIKE '%\\_premig' OR TABLE_NAME LIKE '%\\_rb\\_tmp')`);
  return names === '';
}

/** فقط staging/tmp باقی نمانده (premig = پشتیبانِ عمدی، حساب نمی‌شود) */
function noStageLeft(db: string): boolean {
  const names = sql(db, `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='${db}' AND (TABLE_NAME LIKE 'mig\\_stage\\_%' OR TABLE_NAME LIKE '%\\_rb\\_tmp')`);
  return names === '';
}

const d = ENABLED ? describe : describe.skip;

d('انتقال ایمن D1 → MariaDB (import-d1.php)', () => {
  beforeAll(() => {
    // بررسی صادقانهٔ اتصال — بدون آن skip نمی‌شود، fail می‌شود
    const probe = spawnSync(MYSQL_CLIENT, ['-h', DB_HOST, '-P', DB_PORT, '-u', DB_USER, '-N', '-e', 'SELECT 1'], {
      encoding: 'utf8',
      env: clientEnv(),
      timeout: 15_000,
    });
    if (probe.status !== 0) {
      throw new Error(`اتصال دیتابیس آزمایشی ممکن نشد (${DB_HOST}:${DB_PORT}) — MIGRATE_TEST=1 بدون دیتابیس اجرا نشود: ${probe.stderr}`);
    }
    fs.mkdirSync(WORK, { recursive: true });
  }, 60_000);

  it('مسیر سالم: تعداد برابر + شناسه‌ها + فارسی + ستون generated + schema/FK دست‌نخورده', () => {
    const db = 'migtest_happy';
    createCaseDb(db);
    const baseSchema = schemaFingerprint(db); // اثرانگشت schema قبل از import (شامل sessions→users)
    const baseFks = fkFingerprint(db);
    const dir = freshFixtureDir('happy');
    const r = importInto(db, dir);
    expect(r.code, r.out).toBe(0);
    const c = counts(db);
    expect(c).toEqual({
      customers: 2, board_rates: 1, cover_rates: 1, users: 1, counters: 1,
      app_settings: 2, quotes: 1, quote_snapshots: 1, audit_logs: 2,
    });
    // شناسه‌ها دست‌نخورده
    expect(sql(db, `SELECT id FROM users`)).toBe('11111111-1111-4111-8111-111111111111');
    expect(sql(db, `SELECT number FROM quotes`)).toBe('HB-1405-0007');
    // دادهٔ فارسی سالم
    expect(sql(db, `SELECT name FROM customers WHERE id='22222222-2222-4222-8222-222222222222'`)).toBe('کارخانه جعبه‌سازی نمونه');
    expect(sql(db, `SELECT value FROM app_settings WHERE \`key\`='company_name'`)).toBe('هیراد باکس');
    // ستون generated خودش محاسبه شد (درج نشد ولی مقدار دارد)
    expect(sql(db, `SELECT is_primary_flag FROM users`)).toBe('1');
    // گزارش: پشتیبان premig ساخته شد
    expect(r.out).toContain('_premig');
    expect(r.out).toContain('بازسازی');
    expect(noLeftoverTables(db)).toBe(false); // premig عمداً باقی است (backup)

    // --- قرارداد FK (بازبینی ۲): schema بعد از import باید عین قبل باشد ---
    // (SHOW CREATE شامل CHECKها، indexها، PK/UNIQUE و متن FKهاست؛ sessions هم عمداً
    //  کنترل می‌شود چون RENAME معمولاً FK آن را به users_premig می‌چسباند)
    const afterSchema = schemaFingerprint(db);
    expect(afterSchema).toEqual(baseSchema);
    expect(fkFingerprint(db)).toEqual(baseFks);
    expect(r.out).toContain('محدودیت خارجی');

    // --- رفتار ON DELETE پس از import ---
    // RESTRICT: حذف مشتریِ دارای سفارش باید خطای FK بدهد و سفارش بماند
    let restrictFired = false;
    try {
      sql(db, `DELETE FROM customers WHERE id='22222222-2222-4222-8222-222222222222'`);
    } catch {
      restrictFired = true;
    }
    expect(restrictFired).toBe(true);
    expect(sql(db, `SELECT COUNT(*) FROM quotes`)).toBe('1');
    // RESTRICT (ورودی): حذف کاربرِ سازندهٔ سفارش باید با FK متوقف شود (سفارش هنوز هست)
    let userRestrict = false;
    try {
      sql(db, `DELETE FROM users WHERE id='11111111-1111-4111-8111-111111111111'`);
    } catch {
      userRestrict = true;
    }
    expect(userRestrict).toBe(true);
    expect(sql(db, `SELECT COUNT(*) FROM users`)).toBe('1');
    // CASCADE: حذف سفارش → snapshotهایش پاک شوند
    sql(db, `DELETE FROM quotes WHERE id='66666666-6666-4666-8666-666666666666'`);
    expect(sql(db, `SELECT COUNT(*) FROM quote_snapshots`)).toBe('0');
    // SET NULL: حذف کاربرِ فقط‌لاگ → actor_id در audit_logs صفر نشود، NULL شود
    sql(
      db,
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations, role, active,
        failed_attempts, created_at, updated_at, is_primary, permissions)
       VALUES ('99999999-9999-4999-8999-999999999999', 'audit_only_user', 'کاربر فقط لاگ',
         'h', 's', 1000, 'staff', 1, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 0, '[]')`,
    );
    sql(
      db,
      `INSERT INTO audit_logs (id, actor_id, actor_name, action, entity_type, entity_id, created_at)
       VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '99999999-9999-4999-8999-999999999999',
         'کاربر فقط لاگ', 'test.action', 'user', '99999999-9999-4999-8999-999999999999', '2026-01-01T00:00:00.000Z')`,
    );
    sql(db, `DELETE FROM users WHERE id='99999999-9999-4999-8999-999999999999'`);
    expect(sql(db, `SELECT actor_id FROM audit_logs WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'`)).toBe('NULL');

    // cleanup پشتیبان‌ها (اگر FK به premig چسبیده بود، اینجا شکست می‌خورد)
    expect(runImport([`--config=${writeConfig(db)}`, '--cleanup-backup']).code).toBe(0);
    expect(noLeftoverTables(db)).toBe(true);
    // sessions بعد از حذف پشتیبان هم باید به users اشاره کند
    expect(fkFingerprint(db)).toContain('sessions\tfk_sessions_user');
    expect(fkFingerprint(db)).not.toContain('_premig');
  }, 180_000);

  it('فایل مفقود → توقف (نه جدول خالی) + دادهٔ قبلی حفظ', () => {
    const db = 'migtest_missing';
    createCaseDb(db);
    seedMarker(db);
    const before = counts(db);
    const dir = freshFixtureDir('missing', (d2) => fs.rmSync(path.join(d2, 'quotes.json')));
    const r = importInto(db, dir);
    expect(r.code).toBe(66);
    expect(r.out).toContain('فایل مفقود');
    expect(r.out).toContain('توقف');
    expect(counts(db)).toEqual(before);
    expect(markerIntact(db)).toBe(true);
    expect(noLeftoverTables(db)).toBe(true);
  }, 120_000);

  it('JSON خراب → توقف + دادهٔ قبلی حفظ', () => {
    const db = 'migtest_corrupt';
    createCaseDb(db);
    seedMarker(db);
    const before = counts(db);
    const dir = freshFixtureDir('corrupt', (d2) =>
      fs.writeFileSync(path.join(d2, 'customers.json'), '{this is not json'),
    );
    const r = importInto(db, dir);
    expect(r.code).toBe(66);
    expect(r.out).toContain('JSON خراب');
    expect(counts(db)).toEqual(before);
    expect(markerIntact(db)).toBe(true);
    expect(noLeftoverTables(db)).toBe(true);
  }, 120_000);

  it('خطای درج در میانه (کلید تکراری) → staging پاک، دادهٔ قبلی حفظ', () => {
    const db = 'migtest_midfail';
    createCaseDb(db);
    seedMarker(db);
    const before = counts(db);
    const dir = freshFixtureDir('midfail', (d2) => {
      const p = path.join(d2, 'users.json');
      const j = JSON.parse(fs.readFileSync(p, 'utf8')) as Array<{ results: Array<Record<string, unknown>> }>;
      const rows = j[0].results;
      rows.push({ ...rows[0] }); // کلید تکراری → شکست درج در staging
      fs.writeFileSync(p, JSON.stringify(j));
    });
    // مقصد دارای دادهٔ قبلی است → با تأیید صریح وارد فاز درج می‌شود و آنجا شکست می‌خورد
    const r = importInto(db, dir, ['--force-nonempty']);
    expect(r.code).toBe(69);
    expect(r.out).toContain('دادهٔ قبلی حفظ شد');
    expect(r.out).toContain('جدول');
    expect(counts(db)).toEqual(before);
    expect(markerIntact(db)).toBe(true);
    expect(noLeftoverTables(db)).toBe(true); // هیچ staging باقی‌مانده‌ای نیست
  }, 120_000);

  it('دیتابیس غیرخالی: بدون --force توقف (۶۸) و با فلگ ادامه', () => {
    const db = 'migtest_nonempty';
    createCaseDb(db);
    seedMarker(db);
    const before = counts(db);
    const dir = freshFixtureDir('nonempty');
    // بدون فلگ
    const r1 = importInto(db, dir);
    expect(r1.code).toBe(68);
    expect(r1.out).toContain('--force-nonempty');
    expect(counts(db)).toEqual(before);
    expect(markerIntact(db)).toBe(true);
    expect(noLeftoverTables(db)).toBe(true);
    // با تأیید صریح
    const r2 = importInto(db, dir, ['--force-nonempty']);
    expect(r2.code, r2.out).toBe(0);
    expect(counts(db)).toEqual({
      customers: 2, board_rates: 1, cover_rates: 1, users: 1, counters: 1,
      app_settings: 2, quotes: 1, quote_snapshots: 1, audit_logs: 2,
    });
    expect(markerIntact(db)).toBe(false); // با تأیید صریح، جایگزین شد
  }, 180_000);

  it('dry-run: اعتبارسنجی کامل (فایل مفقود هم کشف می‌شود) و صفر نوشتن', () => {
    const db = 'migtest_dry';
    createCaseDb(db);
    const baseline = counts(db); // فقط ردیف‌های seed مهاجرت‌ها
    // حالت سالم: فقط گزارش، هیچ نوشتنی
    const dirOk = freshFixtureDir('dry-ok');
    const r1 = importInto(db, dirOk, ['--dry-run']);
    expect(r1.code, r1.out).toBe(0);
    expect(r1.out).toContain('DRY-RUN');
    expect(counts(db)).toEqual(baseline);
    // فایل مفقود در dry-run هم باید متوقف کند
    const dirBad = freshFixtureDir('dry-missing', (d2) => fs.rmSync(path.join(d2, 'audit_logs.json')));
    const r2 = importInto(db, dirBad, ['--dry-run']);
    expect(r2.code).toBe(66);
    expect(r2.out).toContain('فایل مفقود');
    expect(counts(db)).toEqual(baseline);
    expect(noLeftoverTables(db)).toBe(true);
  }, 120_000);

  it('rollback: بازگردانی کامل به وضعیت قبل از import', () => {
    const db = 'migtest_rollback';
    createCaseDb(db);
    seedMarker(db);
    const before = counts(db);
    const dir = freshFixtureDir('rollback');
    // ابتدا import موفق (با تأیید صریح چون مقصد نشانگر دارد)
    expect(importInto(db, dir, ['--force-nonempty']).code).toBe(0);
    expect(markerIntact(db)).toBe(false);
    // سپس rollback
    const r = runImport([`--config=${writeConfig(db)}`, '--rollback']);
    expect(r.code, r.out).toBe(0);
    expect(counts(db)).toEqual(before);
    expect(markerIntact(db)).toBe(true);
    // staging/tmp نمانده؛ premig (وضعیت واردشده) عمداً به‌عنوان پشتیبان باقی است
    expect(noStageLeft(db)).toBe(true);
    expect(Number(sql(db, `SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='${db}' AND TABLE_NAME LIKE '%\\_premig'`))).toBe(9);
    expect(runImport([`--config=${writeConfig(db)}`, '--cleanup-backup']).code).toBe(0);
    expect(noLeftoverTables(db)).toBe(true);
  }, 180_000);
});
