<?php
/**
 * hiradbox — import-d1.php (نسخهٔ ایمن‌شده — بازبینی دوم)
 * انتقال دادهٔ خروجی‌گرفته‌شدهٔ D1 (JSON از export-d1.sh) به MariaDB.
 * اجرا توسط «مالک»؛ هیچ رمزی در این فایل نیست — اتصال از config.local.php می‌آید.
 *
 * مصرف:
 *   php netafraz/tools/import-d1.php --dir=d1-export            ← فقط روی دیتابیس «خالی»
 *   php netafraz/tools/import-d1.php --dir=d1-export --dry-run  ← اعتبارسنجی کامل، بدون نوشتن
 *   php netafraz/tools/import-d1.php --dir=d1-export --force-nonempty  ← تأیید صریح مقصد غیرخالی
 *   php netafraz/tools/import-d1.php --rollback                 ← بازگردانی به وضعیت قبل از import
 *   php netafraz/tools/import-d1.php --cleanup-backup           ← حذف جدول‌های پشتیان premig
 *
 * قرارداد ایمنی (بازبینی مدیر پروژه):
 *  ۱) هیچ نوشتنی تا «اعتبارسنجی کامل» هر ۹ فایل (وجود، JSON، ساختار، ستون‌ها،
 *     نوع داده‌ها، شمار رکوردها) انجام نمی‌شود؛ فایل مفقود/خراب = توقف (نه جدول خالی).
 *  ۲) پیش‌فرض: مقصد باید خالی باشد (ردیف‌های seed مهاجرت‌ها = خالی)؛ دادهٔ غیرseed بدون
 *     --force-nonempty متوقف می‌شود.
 *  ۳) نوشتن در «جداول staging» (mig_stage_*) می‌رود؛ فقط پس از تطابق تعدادها،
 *     با یک RENAME اتمی چندجدوله جایگزین می‌شود. شکست در میانه = staging حذف،
 *     دادهٔ قبلی دست‌نخورده. جدول‌های قبلی به‌صورت *_premig نگه داشته می‌شوند
 *     (backup برای --rollback).
 *  ۴) dry-run هم همهٔ فایل‌ها/ستون‌ها/تعدادها را بررسی می‌کند و هیچ‌چیز نمی‌نویسد.
 *
 * ⚠️ فقط روی دیتابیسی اجرا کنید که migrations-mariadb قبلاً روی آن خورده است.
 * ⚠️ هرگز روی دیتابیس واقعی/محصول بدون پشتیبان و بررسی dry-run اجرا نکنید.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "فقط از خط فرمان اجرا می‌شود.\n");
    exit(64);
}

/** جدول‌ها به ترتیب FK: والد‌ها اول (برای گزارش؛ swap اتمی یک‌جا انجام می‌شود) */
const ORDER = [
    'customers', 'board_rates', 'cover_rates', 'users', 'counters',
    'app_settings', 'quotes', 'quote_snapshots', 'audit_logs',
];
/** جدول‌هایی که هرگز منتقل نمی‌شوند (سیاست نشست) */
const SKIP = ['sessions', 'login_attempts'];
const STAGE_PREFIX = 'mig_stage_';
const BACKUP_SUFFIX = '_premig';

$dir = null;
$dryRun = false;
$forceNonempty = false;
$doRollback = false;
$doCleanup = false;
$configPath = null;
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--dir=')) $dir = substr($arg, 6);
    elseif ($arg === '--dry-run') $dryRun = true;
    elseif ($arg === '--force-nonempty') $forceNonempty = true;
    elseif ($arg === '--rollback') $doRollback = true;
    elseif ($arg === '--cleanup-backup') $doCleanup = true;
    elseif (str_starts_with($arg, '--config=')) $configPath = substr($arg, 9);
    else { fwrite(STDERR, "آرگومان نامعتبر: $arg\n"); exit(64); }
}

if (!$doRollback && !$doCleanup && $dir === null) {
    fwrite(STDERR, "--dir= الزامی است (پوشهٔ خروجی export-d1.sh)\n");
    exit(64);
}
if ($doRollback && $dir !== null) {
    fwrite(STDERR, "--rollback و --dir با هم معنا ندارند.\n");
    exit(64);
}

$configPath ??= __DIR__ . '/../app/config/config.local.php';
if (!is_file($configPath)) { fwrite(STDERR, "config یافت نشد: $configPath\n"); exit(78); }
$cfg = require $configPath;
$db = $cfg['db'] ?? null;
if (!is_array($db)) { fwrite(STDERR, "بخش db در config نیست.\n"); exit(78); }
$dbName = $db['database'] ?? $db['name'] ?? null;
$dbUser = $db['username'] ?? $db['user'] ?? null;
if (!is_string($dbName) || !is_string($dbUser)) {
    fwrite(STDERR, "کلیدهای db (نام دیتابیس/کاربر) در config نیست.\n");
    exit(78);
}

function connect(array $db, string $dbName, string $dbUser): PDO
{
    $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        $db['host'] ?? 'localhost', (int) ($db['port'] ?? 3306), $dbName);
    try {
        return new PDO($dsn, $dbUser, $db['password'] ?? '', [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    } catch (Throwable $e) {
        fwrite(STDERR, "اتصال ناموفق: " . $e->getMessage() . "\n");
        exit(69);
    }
}

function phValue(mixed $v): mixed
{
    if (is_bool($v)) return $v ? 1 : 0;
    if (is_array($v)) return json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return $v;
}

/** ---------- فاز ۱: اعتبارسنجی کامل فایل‌ها (بدون هیچ اتصال/نوشتن DB) ---------- */
function validateFiles(string $dir): array
{
    $errors = [];
    $data = [];   // table => ['rows'=>array, 'cols'=>string[], 'count'=>int]
    foreach (ORDER as $t) {
        $path = "$dir/$t.json";
        if (!is_file($path)) {
            $errors[] = "فایل مفقود: $t.json (جدول خالی تلقی نمی‌شود — توقف)";
            continue;
        }
        $raw = file_get_contents($path);
        if ($raw === false || trim($raw) === '') {
            $errors[] = "فایل خالی/نامعتبر: $t.json";
            continue;
        }
        $json = json_decode($raw, true);
        if (!is_array($json)) {
            $errors[] = "JSON خراب: $t.json (" . json_last_error_msg() . ")";
            continue;
        }
        // فرمت wrangler: [{results:[...] }] | {results:[...]} | آرایهٔ سادهٔ رکوردها
        if (isset($json[0]['results']) && is_array($json[0]['results'])) $rows = $json[0]['results'];
        elseif (isset($json['results']) && is_array($json['results'])) $rows = $json['results'];
        elseif (array_is_list($json)) $rows = $json;
        else { $errors[] = "ساختار ناشناختهٔ JSON: $t.json"; continue; }

        if ($rows === []) {   // جدول واقعاً خالی در منبع — فایل معتبر است
            $data[$t] = ['rows' => [], 'cols' => [], 'count' => 0];
            continue;
        }
        $cols = null;
        $ok = true;
        foreach ($rows as $i => $r) {
            if (!is_array($r) || $r === [] || array_is_list($r)) {
                $errors[] = "$t.json: رکورد #" . ($i + 1) . " شیء نیست";
                $ok = false;
                break;
            }
            $keys = array_keys($r);
            sort($keys);
            if ($cols === null) { $cols = $keys; sort($cols); }
            elseif ($keys !== $cols) {
                $errors[] = "$t.json: ستون‌های رکورد #" . ($i + 1) . " با رکورد اول یکی نیست";
                $ok = false;
                break;
            }
        }
        if (!$ok || $cols === null) continue;
        $data[$t] = ['rows' => $rows, 'cols' => $cols, 'count' => count($rows)];
    }
    return [$data, $errors];
}

/** ---------- فاز ۲: تطابق ستون‌ها/نوع داده با شمای مقصد (فقط خواندن) ---------- */
function validateAgainstSchema(PDO $pdo, array $data): array
{
    $errors = [];
    foreach ($data as $t => $info) {
        if ($info['count'] === 0) continue;
        try {
            $stmt = $pdo->query("SHOW FULL COLUMNS FROM `$t`");
        } catch (Throwable $e) {
            $errors[] = "جدول مقصد $t وجود ندارد (migrations-mariadb اجرا شده؟)";
            continue;
        }
        $tableCols = [];
        foreach ($stmt->fetchAll() as $c) {
            $tableCols[$c['Field']] = [
                'type' => strtolower((string) $c['Type']),
                'nullable' => strtoupper((string) $c['Null']) === 'YES',
                'default' => $c['Default'],
                'generated' => str_contains(strtoupper((string) $c['Extra']), 'GENERATED'),
            ];
        }
        foreach ($info['cols'] as $col) {
            if (!isset($tableCols[$col])) {
                $errors[] = "$t: ستون ناشناخته در فایل: `$col`";
                continue;
            }
            $meta = $tableCols[$col];
            if ($meta['generated']) continue;   // ستون تولیدشده: درج نمی‌شود
            $isIntType = (bool) preg_match('/^(tinyint|smallint|mediumint|int|bigint|bit)/', $meta['type']);
            $isFloatType = (bool) preg_match('/^(decimal|float|double|numeric)/', $meta['type']);
            foreach ($info['rows'] as $i => $r) {
                $v = $r[$col];
                if ($v === null) {
                    if (!$meta['nullable'] && $meta['default'] === null) {
                        $errors[] = "$t.`$col` رکورد #" . ($i + 1) . ": NULL در ستون NOT NULL بدون پیش‌فرض";
                        break;
                    }
                    continue;
                }
                if ($isIntType) {
                    $valid = is_int($v) || (is_float($v) && fmod($v, 1.0) === 0.0)
                        || (is_string($v) && $v !== '' && preg_match('/^-?\d+$/', $v) === 1);
                    if (is_float($v) && fmod($v, 1.0) !== 0.0) $valid = false; // اعشار برای int ممنوع
                    if (!$valid) {
                        $errors[] = "$t.`$col` رکورد #" . ($i + 1) . ": مقدار عددی صحیح نیست (" . json_encode($v, JSON_UNESCAPED_UNICODE) . ")";
                        break;
                    }
                } elseif ($isFloatType) {
                    $valid = is_int($v) || is_float($v)
                        || (is_string($v) && $v !== '' && preg_match('/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/', $v) === 1);
                    if (!$valid) {
                        $errors[] = "$t.`$col` رکورد #" . ($i + 1) . ": مقدار عددی اعشاری معتبر نیست (" . json_encode($v, JSON_UNESCAPED_UNICODE) . ")";
                        break;
                    }
                } elseif (is_array($v)) {
                    $errors[] = "$t.`$col` رکورد #" . ($i + 1) . ": مقدار آرایه‌ای برای ستون غیرJSON";
                    break;
                }
                // رشته/عدد/بول برای varchar/text/json/datetime: پذیرفته (تبدیل موقع درج)
            }
        }
        // ستون‌های NOT NULL بدون پیش‌فرض که در فایل نیستند
        foreach ($tableCols as $col => $meta) {
            if ($meta['generated']) continue;
            if (in_array($col, $info['cols'], true)) continue;
            if (!$meta['nullable'] && $meta['default'] === null) {
                $errors[] = "$t: ستون `$col` در فایل نیست اما NOT NULL بدون پیش‌فرض است";
            }
        }
    }
    return $errors;
}

/**
 * کلیدهای app_settings که خود مهاجرت‌ها (0002/0004) می‌سازند؛ و counter پیش‌فرض.
 * این ردیف‌ها «دادهٔ مالک» نیستند: مقصدِ تازه-مهاجرت‌شده «خالی» حساب می‌شود.
 * (هر ردیف دیگری در این دو جدول یا updated_by پر = دادهٔ واقعی/تغییریافته → غیرخالی)
 */
const SEED_SETTING_KEYS = [
    'board_trim_mm', 'lid_clearance_mm', 'cover_turn_in_mm', 'default_profit_percent',
    'default_tax_percent', 'quote_validity_days', 'company_name', 'company_phone',
    'company_address', 'company_national_id', 'company_note',
    'cover_paper_gsm', 'cover_paper_price_per_gram_toman', 'cellophane_price_per_cm2_toman',
    'cover_waste_tiers', 'four_color_zinc_price_per_plate_toman', 'four_color_print_tiers',
    'uv_price_per_box_toman', 'uv_minimum_quantity', 'uv_stencil_cost_toman',
];

/** جدول‌هایی که «دادهٔ غیرseed» دارند (تعداد ردیف‌های غیرseed) */
function nonEmptyTables(PDO $pdo): array
{
    $bad = [];
    foreach (['users', 'customers', 'board_rates', 'cover_rates', 'quotes', 'quote_snapshots', 'audit_logs'] as $t) {
        $c = (int) $pdo->query("SELECT COUNT(*) FROM `$t`")->fetchColumn();
        if ($c > 0) $bad[$t] = $c;
    }
    $c = (int) $pdo->query("SELECT COUNT(*) FROM counters WHERE NOT (`name`='quote_number' AND `value`=0)")->fetchColumn();
    if ($c > 0) $bad['counters'] = $c;
    $keys = implode(',', array_map(static fn (string $k): string => "'" . $k . "'", SEED_SETTING_KEYS));
    $c = (int) $pdo->query("SELECT COUNT(*) FROM app_settings WHERE `key` NOT IN ($keys) OR updated_by IS NOT NULL")->fetchColumn();
    if ($c > 0) $bad['app_settings'] = $c;
    return $bad;
}

function tableCounts(PDO $pdo): array
{
    $out = [];
    foreach (ORDER as $t) {
        $out[$t] = (int) $pdo->query("SELECT COUNT(*) FROM `$t`")->fetchColumn();
    }
    return $out;
}

function existingTables(PDO $pdo): array
{
    $names = [];
    foreach ($pdo->query("SHOW TABLES") as $r) $names[] = array_values($r)[0];
    return $names;
}

function report(string $title, array $before, array $after, array $source, array $inserted): void
{
    echo "\n== $title\n";
    printf("  %-16s %-8s %-8s %-8s %-8s %s\n", 'جدول', 'قبل', 'بعد', 'درج', 'منبع', '');
    foreach (ORDER as $t) {
        printf("  %-16s %-8s %-8s %-8d %-8d %s\n",
            $t,
            $before[$t] ?? '—',
            is_int($after[$t] ?? null) ? (string) $after[$t] : '—',
            $inserted[$t] ?? 0,
            $source[$t] ?? 0,
            ($after[$t] ?? null) === ($source[$t] ?? null) ? '✓' : '');
    }
}

/* =============================== حالت‌ها =============================== */

$pdo = connect($db, $dbName, $dbUser);

// ---------- cleanup-backup ----------
if ($doCleanup) {
    $existing = existingTables($pdo);
    $n = 0;
    // جدول‌های پشتیبان بین خودشان FK دارند (پس از RENAME) — حذف با FK خامی
    $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
    try {
        foreach (ORDER as $t) {
            $b = $t . BACKUP_SUFFIX;
            if (in_array($b, $existing, true)) { $pdo->exec("DROP TABLE `$b`"); $n++; echo "DROP `$b`\n"; }
        }
    } finally {
        $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
    }
    echo "OK — $n جدول پشتیان حذف شد.\n";
    exit(0);
}

// ---------- rollback ----------
if ($doRollback) {
    $existing = existingTables($pdo);
    $missing = [];
    foreach (ORDER as $t) if (!in_array($t . BACKUP_SUFFIX, $existing, true)) $missing[] = $t . BACKUP_SUFFIX;
    if ($missing !== []) {
        fwrite(STDERR, "rollback ممکن نیست؛ پشتیان ندارد: " . implode(', ', $missing) . "\n");
        exit(78);
    }
    // یک RENAME اتمی چندجدوله: t <-> t_premig برای همه در یک گزاره
    $stmt = 'RENAME TABLE ' . implode(', ', array_merge(...array_map(
        static function (string $t): array {
            return ["`$t` TO `{$t}__rb_tmp`", "`{$t}" . BACKUP_SUFFIX . "` TO `$t`", "`{$t}__rb_tmp` TO `{$t}" . BACKUP_SUFFIX . "`"];
        },
        ORDER
    )));
    try {
        $pdo->exec($stmt);
    } catch (Throwable $e) {
        fwrite(STDERR, "rollback ناموفق (داده دست‌نخورده): " . $e->getMessage() . "\n");
        exit(69);
    }
    echo "OK — وضعیت به قبل از import برگشت (پشتیان‌ها = وضعیت فعلیِ جایگزین‌شده).\n";
    exit(0);
}

// ---------- import عادی ----------
$dir = realpath($dir) ?: $dir;
if (!is_dir($dir)) { fwrite(STDERR, "پوشه یافت نشد: $dir\n"); exit(66); }

echo "== فاز ۱: اعتبارسنجی فایل‌ها (بدون هیچ نوشتنی)\n";
[$data, $fileErrors] = validateFiles($dir);

$source = [];
foreach (ORDER as $t) $source[$t] = $data[$t]['count'] ?? 0;

if ($fileErrors !== []) {
    foreach ($fileErrors as $e) fwrite(STDERR, "  ✗ $e\n");
    fwrite(STDERR, "توقف: هیچ تغییری ایجاد نشد.\n");
    exit(66);
}
foreach (ORDER as $t) {
    printf("  ✓ %-16s %d رکورد، %d ستون\n", $t, $data[$t]['count'], count($data[$t]['cols']));
}

echo "== فاز ۲: تطابق ستون/نوع با شمای مقصد\n";
$schemaErrors = validateAgainstSchema($pdo, $data);
if ($schemaErrors !== []) {
    foreach ($schemaErrors as $e) fwrite(STDERR, "  ✗ $e\n");
    fwrite(STDERR, "توقف: هیچ تغییری ایجاد نشد.\n");
    exit(66);
}
echo "  ✓ ستون‌ها و انواع داده با شمای دیتابیس مقصد خوانده می‌شوند\n";

echo "== فاز ۳: بررسی وضعیت دیتابیس مقصد\n";
$existing = existingTables($pdo);
foreach (ORDER as $t) {
    if (!in_array($t, $existing, true)) {
        fwrite(STDERR, "جدول `$t` در مقصد نیست — اول migrations-mariadb اجرا شود.\n");
        exit(78);
    }
    if (in_array($t . BACKUP_SUFFIX, $existing, true)) {
        fwrite(STDERR, "پشتیان قدیمی `{$t}" . BACKUP_SUFFIX . "` هست — اول --cleanup-backup یا --rollback کنید.\n");
        exit(78);
    }
}
$before = tableCounts($pdo);
// «خالی» = هیچ دادهٔ غیرseed ندارد (ردیف‌های seed مهاجرت‌ها حساب نمی‌شوند)
$nonEmpty = nonEmptyTables($pdo);
if ($nonEmpty !== [] && !$forceNonempty) {
    fwrite(STDERR, "مقصد خالی نیست (دادهٔ غیرseed: " . implode(', ', array_keys($nonEmpty)) . ")\n");
    fwrite(STDERR, "بدون تأیید صریح متوقف شدم و هیچ تغییری ندادم. برای ادامه --force-nonempty بدهید (پیشنهاد: اول پشتیبان بگیرید).\n");
    exit(68);
}
echo "  ✓ مقصد: " . ($nonEmpty === [] ? 'خالی (فقط seed مهاجرت‌ها)' : 'غیرخالی (تأیید صریح --force-nonempty)') . "\n";

if ($dryRun) {
    report('DRY-RUN — همهٔ فایل‌ها/ستون‌ها/تعدادها بررسی شد؛ چیزی نوشته نشد', $before, [], $source, []);
    echo "\nDRY-RUN ok — هیچ نوشتنی انجام نشد.\n";
    exit(0);
}

// ---------- فاز ۴: staging ----------
echo "== فاز ۴: ساخت staging و درج (شکست اینجا = دادهٔ قبلی دست‌نخورده)\n";
$inserted = [];
$stages = [];
try {
    $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
    foreach (ORDER as $t) {
      try {
        $stage = STAGE_PREFIX . $t;
        $stages[] = $stage;
        $pdo->exec("DROP TABLE IF EXISTS `$stage`");
        $pdo->exec("CREATE TABLE `$stage` LIKE `$t`");
        $rows = $data[$t]['rows'];
        if ($rows === []) { $inserted[$t] = 0; continue; }
        // ستون‌های تولیدشده (GENERATED) هرگز درج نمی‌شوند
        $gen = [];
        foreach ($pdo->query("SHOW FULL COLUMNS FROM `$t`") as $c) {
            if (str_contains(strtoupper((string) $c['Extra']), 'GENERATED')) $gen[] = $c['Field'];
        }
        $cols = array_values(array_diff($data[$t]['cols'], $gen));
        $colSql = '`' . implode('`, `', $cols) . '`';
        $ph = '(' . implode(', ', array_fill(0, count($cols), '?')) . ')';
        $stmt = $pdo->prepare("INSERT INTO `$stage` ($colSql) VALUES $ph");
        $n = 0;
        foreach ($rows as $r) {
            // دقیقاً در ترتیب $cols — نه ترتیب فایل (ستون generated حذف شده)
            $stmt->execute(array_map(fn ($c) => phValue($r[$c] ?? null), $cols));
            $n++;
        }
        $inserted[$t] = $n;
        $stageCount = (int) $pdo->query("SELECT COUNT(*) FROM `$stage`")->fetchColumn();
        if ($stageCount !== $n || $n !== $data[$t]['count']) {
            throw new RuntimeException("تعداد staging برای $t برابر منبع نیست ($stageCount != $n)");
        }
        echo "  ✓ $t: $n رکورد در staging\n";
      } catch (Throwable $et) {
        throw new RuntimeException("جدول `$t`: " . $et->getMessage(), 0, $et);
      }
    }
    $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
} catch (Throwable $e) {
    // پاک‌سازی staging؛ جدول‌های اصلی از ابتدا دست‌نخورده‌اند
    try {
        $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
        foreach ($stages as $s) $pdo->exec("DROP TABLE IF EXISTS `$s`");
        $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
    } catch (Throwable) { /* بی‌خطر */ }
    fwrite(STDERR, "شکست در staging (دادهٔ قبلی حفظ شد، هیچ swap انجام نشد): " . $e->getMessage() . "\n");
    exit(69);
}

// ---------- فاز ۵: swap اتمی ----------
echo "== فاز ۵: جایگزینی اتمی (یک RENAME چندجدوله)\n";
$parts = [];
foreach (ORDER as $t) {
    $parts[] = "`$t` TO `" . $t . BACKUP_SUFFIX . "`";
    $parts[] = "`" . STAGE_PREFIX . $t . "` TO `$t`";
}
try {
    $pdo->exec('RENAME TABLE ' . implode(', ', $parts));
} catch (Throwable $e) {
    // شکست قبل از اعمال؟ staging حذف، اصلی‌ها سر جا
    try {
        $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
        foreach (ORDER as $t) $pdo->exec("DROP TABLE IF EXISTS `" . STAGE_PREFIX . $t . "`");
        $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
    } catch (Throwable) { /* بی‌خطر */ }
    fwrite(STDERR, "شکست در swap (دادهٔ قبلی حفظ شد): " . $e->getMessage() . "\n");
    exit(69);
}

// ---------- فاز ۶: تأیید نهایی ----------
$after = tableCounts($pdo);
$mismatch = [];
foreach (ORDER as $t) {
    if (($after[$t] ?? -1) !== $source[$t]) $mismatch[] = "$t (بعد=" . ($after[$t] ?? '?') . "، منبع={$source[$t]})";
}
if ($mismatch !== []) {
    fwrite(STDERR, "عدم تطابق نهایی — rollback با --rollback ممکن است: " . implode('، ', $mismatch) . "\n");
    exit(1);
}

report('گزارش نهایی Import', $before, $after, $source, $inserted);
echo "\nپشتیان وضعیت قبل: جدول‌های *" . BACKUP_SUFFIX . " (برای بازگردانی: --rollback؛ برای حذف: --cleanup-backup)\n";
echo "سیاست نشست: " . implode(', ', SKIP) . " منتقل نشد (ورود مجدد الزامی)\n";
echo "OK — همهٔ جدول‌ها با تعداد برابر منتقل شدند.\n";
exit(0);
