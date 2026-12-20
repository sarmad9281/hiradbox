<?php
/**
 * hiradbox — import-d1.php
 * انتقال دادهٔ خروجی‌گرفته‌شدهٔ D1 (JSON از export-d1.sh) به MariaDB.
 * اجرا توسط «مالک»؛ هیچ رمزی در این فایل نیست — اتصال از config.local.php می‌آید.
 *
 * مصرف:
 *   php netafraz/tools/import-d1.php --dir=d1-export            ← اجرای واقعی
 *   php netafraz/tools/import-d1.php --dir=d1-export --dry-run   ← فقط گزارش
 *
 * ویژگی‌ها:
 *   - حفظ شناسه‌ها (uuidها دست‌نخورده کپی می‌شوند)
 *   - دادهٔ فارسی با utf8mb4 (اتصال و رشته‌ها)
 *   - گزارش تعداد رکوردها قبل/بعد برای هر جدول
 *   - سیاست نشست: sessions و login_attempts منتقل نمی‌شوند (ورود مجدد)
 *   - ترتیب FK رعایت می‌شود؛ جدول‌های مقصد اول خالی می‌شوند
 *
 * ⚠️ فقط روی دیتابیسی اجرا کنید که migrations-mariadb قبلاً روی آن خورده است.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "فقط از خط فرمان اجرا می‌شود.\n");
    exit(64);
}

$dir = null;
$dryRun = false;
$configPath = null;
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--dir=')) $dir = substr($arg, 6);
    elseif ($arg === '--dry-run') $dryRun = true;
    elseif (str_starts_with($arg, '--config=')) $configPath = substr($arg, 9);
    else { fwrite(STDERR, "آرگومان نامعتبر: $arg\n"); exit(64); }
}
if ($dir === null) { fwrite(STDERR, " --dir= الزامی است (پوشهٔ خروجی export-d1.sh)\n"); exit(64); }
$dir = realpath($dir) ?: $dir;
if (!is_dir($dir)) { fwrite(STDERR, "پوشه یافت نشد: $dir\n"); exit(66); }

$configPath ??= __DIR__ . '/../app/config/config.local.php';
if (!is_file($configPath)) { fwrite(STDERR, "config یافت نشد: $configPath\n"); exit(78); }
$cfg = require $configPath;
$db = $cfg['db'] ?? null;
if (!is_array($db)) { fwrite(STDERR, "بخش db در config نیست.\n"); exit(78); }
// پشتیبانی از هر دو سبک کلید (config محلی اپ: name/user)
$dbName = $db['database'] ?? $db['name'] ?? null;
$dbUser = $db['username'] ?? $db['user'] ?? null;
if (!is_string($dbName) || !is_string($dbUser)) {
    fwrite(STDERR, "کلیدهای db (نام دیتابیس/کاربر) در config نیست.\n");
    exit(78);
}

/** جدول‌ها به ترتیب FK: والد‌ها اول (خالی‌کردن برعکس همین ترتیب است) */
const ORDER = [
    'customers', 'board_rates', 'cover_rates', 'users', 'counters',
    'app_settings', 'quotes', 'quote_snapshots', 'audit_logs',
];
/** جدول‌هایی که هرگز منتقل نمی‌شوند (سیاست نشست) */
const SKIP = ['sessions', 'login_attempts'];

$dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
    $db['host'] ?? 'localhost', (int) ($db['port'] ?? 3306), $dbName);
try {
    $pdo = new PDO($dsn, $dbUser, $db['password'] ?? '', [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (Throwable $e) {
    fwrite(STDERR, "اتصال ناموفق: " . $e->getMessage() . "\n");
    exit(69);
}

function loadRows(string $dir, string $table): array
{
    $path = "$dir/$table.json";
    if (!is_file($path)) return [];   // جدول خالی/غایب در منبع → رد می‌شود
    $json = json_decode((string) file_get_contents($path), true);
    if (!is_array($json)) throw new RuntimeException("JSON نامعتبر: $path");
    // فرمت wrangler: [{results:[...] }] یا آرایهٔ ساده
    if (isset($json[0]['results'])) return $json[0]['results'];
    if (isset($json['results'])) return $json['results'];
    if (array_is_list($json)) return $json;
    throw new RuntimeException("ساختار ناشناخته: $path");
}

function phValue(mixed $v): mixed
{
    if (is_bool($v)) return $v ? 1 : 0;
    if (is_array($v)) return json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return $v;
}

$report = [];
$failures = [];

echo "== import D1 → " . ($dbName) . ($dryRun ? " [DRY-RUN]" : "") . "\n";
echo "سیاست نشست: " . implode(', ', SKIP) . " منتقل نمی‌شوند (ورود مجدد الزامی)\n\n";

// خالی‌کردن به ترتیب معکوس FK + شمارش «قبل»
$before = [];
foreach (ORDER as $t) {
    $before[$t] = (int) $pdo->query("SELECT COUNT(*) FROM `$t`")->fetchColumn();
}
if (!$dryRun) {
    $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
    foreach (array_reverse(ORDER) as $t) {
        $pdo->exec("TRUNCATE TABLE `$t`");
    }
    $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
}

foreach (ORDER as $t) {
    try {
        $rows = loadRows($dir, $t);
        $inserted = 0;
        if (!$dryRun && $rows !== []) {
            $cols = array_keys($rows[0]);
            $colSql = '`' . implode('`, `', $cols) . '`';
            $placeholders = '(' . implode(', ', array_fill(0, count($cols), '?')) . ')';
            $stmt = $pdo->prepare("INSERT INTO `$t` ($colSql) VALUES $placeholders");
            $pdo->beginTransaction();
            foreach ($rows as $r) {
                $stmt->execute(array_map('phValue', array_values($r)));
                $inserted++;
            }
            $pdo->commit();
        } elseif ($dryRun) {
            $inserted = count($rows);
        }
        $after = (int) $pdo->query("SELECT COUNT(*) FROM `$t`")->fetchColumn();
        $report[] = [$t, $before[$t], $after, $inserted, count($rows)];
        $ok = $dryRun || $after === count($rows);
        if (!$ok) $failures[] = $t;
        printf("  %-16s قبل:%-5d بعد:%-5s درج:%-5d منبع:%-5d %s\n",
            $t, $before[$t], $dryRun ? '—' : (string) $after, $inserted, count($rows),
            $ok ? '✓' : '✗');
    } catch (Throwable $e) {
        $failures[] = $t;
        printf("  %-16s خطا: %s\n", $t, $e->getMessage());
        if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    }
}

echo "\n== گزارش نهایی\n";
printf("  جدول‌ها: %d | شکست: %d\n", count(ORDER), count($failures));
foreach (SKIP as $t) {
    printf("  %-16s منتقل نشد (سیاست نشست)\n", $t);
}
if ($failures !== []) {
    echo "شکست در: " . implode(', ', $failures) . "\n";
    exit(1);
}
echo ($dryRun ? "DRY-RUN ok — چیزی نوشته نشد.\n" : "OK — همهٔ جدول‌ها با تعداد برابر منتقل شدند.\n");
exit(0);
