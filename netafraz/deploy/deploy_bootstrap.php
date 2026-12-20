<?php
/**
 * hiradbox — deploy_bootstrap.php (نصب‌کنندهٔ انتشار برای مدل «Cron یک‌باره» — DirectAdmin)
 * ============================================================
 * فایل پایدار: یک‌بار روی هاست کپی می‌شود و هنگام swap دست نمی‌خورد.
 * ورودی Cron (فرمان واقعی — بدون آرگومان؛ SHA از deploy_target.json کنار همین فایل):
 *
 *   /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php
 *
 * شکل‌های دیگر مصرف:
 *   /usr/local/bin/php .../deploy_bootstrap.php SHA=<40hex> [TAG=release-<40hex>] [RELEASE=owner/repo] [--force]
 *   /usr/local/bin/php .../deploy_bootstrap.php --rollback
 *   /usr/local/bin/php .../deploy_bootstrap.php --status
 *   /usr/local/bin/php .../deploy_bootstrap.php --check
 *
 * جریان نصب (یک‌بار Cron):
 *   ۱) خواندن هدف: آرگومان SHA=… یا فایل کنارِ اسکریپت deploy_target.json
 *      {"sha":"<40hex>"}   (repo/tag اختیاری؛ پیش‌فرض repo=sarmad9281/hiradbox، tag=release-<sha>)
 *   ۲) دریافت metadata از GitHub API (مخزن عمومی — بدون توکن) و trust anchor =
 *      «digest» ثبت‌شدهٔ API برای asset (کانالی جدا از خودِ فایل دانلودی)
 *   ۳) دانلود hiradbox-<SHA>.tar.gz و تطبیق sha256 با digest API
 *   ۴) استخراج در staging (var/deploy/staging.*) با کنترل مسیر (بدون ..، بدون لینک)
 *   ۵) اعتبارسنجی: نام ریشه hiradbox-<SHA>، فایل‌های امضایی، ردِ placeholder،
 *      asset واقعی Vite، MANIFEST.sha256 همهٔ فایل‌ها، حجم منطقی
 *   ۶) ادغام public_html/uploads فعلی در بستهٔ جدید (حفظ آپلودها)
 *   ۷) swap اتمیک app/src و public_html با rollback فوری؛ config.local.php و var/ دست نمی‌خورند
 *   ۸) ثبت status در var/status.json (بیرون از public_html — غیرعمومی) + لاگ var/logs/deploy.log
 *   ۹) پس از موفقیت: حذف خطِ همین اسکریپت از crontab کاربر (بهترین تلاش؛ در صورت شکست،
 *      اجرای بعدی دوباره تلاش می‌کند و راهنمای هاست، حذف دستی را توضیح می‌دهد)
 *
 * پیش‌نیازها (با --check قابل راستی‌آزمایی روی هاست — همین تست‌ها آن را می‌سنجند):
 *   - PHP >= 7.4 با CLI (روی DirectAdmin: /usr/local/bin/php)
 *   - ext-json و ext-zlib (پیش‌فرضِ هر PHP؛ برای JSON و استخراج tar.gz)
 *   - دسترسی HTTPS: ext-curl یا (allow_url_fopen=On + ext-openssl)
 *   - نوشتن در دامنهٔ هاست (ساخت var/)
 *   - هیچ فراخوانی shell، هیچ افزونهٔ دیگر، هیچ Bash، هیچ توکن/رمزی لازم نیست.
 *
 * قواعد امنیتی (هم‌ارز با run-release.sh):
 *   - SHA الزامی است (40 کاراکتر hex)؛ نصب شاخهٔ متحرک بدون SHA ممنوع.
 *   - بدون احراز هویت: مخزن عمومی؛ توکن در URL/آرگومان/لاگ/فایل مخزن نمی‌آید
 *     (GITHUB_TOKEN فقط از env و فقط برای rate-limit اختیاری).
 *   - قفل flock: اجرای همزمان → خروج بی‌صدا با کد ۷۵ (بدون خراب‌کردن status قبلی).
 *   - شکست در هر مرحله = staging حذف + نسخهٔ جاری دست‌نخورده + status غیرصفر.
 *   - هوک‌های تست (فقط برای تست‌ها): GITHUB_API_BASE، TEST_FAIL_STAGE=after_src_prev|after_web_prev،
 *     DEPLOY_CRONTAB_FILE (مسیر جایگزین crontab برای تست حذف Cron).
 *
 * کدهای خروج: 0 موفق | 64 ورودی/پیکربندی | 65 دانلود/API | 66 اعتبارسنجی |
 *   67 شکست swap | 69 شکست swap در rollback | 75 قفل همزمان | 78 rollback بدون نسخهٔ قبلی
 * ============================================================
 */
declare(strict_types=1);

// ---------- ثابت‌ها ----------
const EX_OK = 0;
const EX_USAGE = 64;
const EX_DOWNLOAD = 65;
const EX_VALIDATE = 66;
const EX_SWAP = 67;
const EX_ROLLBACK_SWAP = 69;
const EX_TEMPFAIL = 75;
const EX_CONFIG = 78;

const MIN_SIZE_BYTES = 100 * 1024;        // کمینهٔ حجم منطقی (src + web)
const MIN_DOWNLOAD_BYTES = 10 * 1024;     // کمینهٔ اندازهٔ دانلود (نشانهٔ قطعی)
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024; // سقف ایمن دانلود
const PLACEHOLDER_TOKEN = 'HIRADBOX_PLACEHOLDER';
const DEFAULT_REPO = 'sarmad9281/hiradbox';
const UA = 'hiradbox-deploy-bootstrap';

define('APP_ROOT', __DIR__);              // فایل کنارِ ریشهٔ دامنه: /home/USER/domains/DOMAIN/
const LOCK_FILE = APP_ROOT . '/var/locks/deploy.lock';
const STATUS_FILE = APP_ROOT . '/var/status.json';
const LOG_FILE = APP_ROOT . '/var/logs/deploy.log';
const STAGING_ROOT = APP_ROOT . '/var/deploy';
const TARGET_FILE = APP_ROOT . '/deploy_target.json';

// ---------- کمکی‌های عمومی ----------
function logLine(string $msg): void
{
    @file_put_contents(LOG_FILE, gmdate('Y-m-d\TH:i:s\Z') . ' ' . $msg . "\n", FILE_APPEND);
}

function ensureDirs(): bool
{
    foreach ([dirname(LOCK_FILE), dirname(LOG_FILE), STAGING_ROOT] as $d) {
        if (!is_dir($d) && !@mkdir($d, 0755, true) && !is_dir($d)) {
            return false;
        }
    }
    return true;
}

function writeStatus(string $result, int $code, string $sha = '', string $tag = '', array $extra = []): void
{
    $payload = array_merge([
        'result' => $result,
        'exitCode' => $code,
        'sha' => $sha,
        'tag' => $tag,
        'time' => gmdate('Y-m-d\TH:i:s\Z'),
    ], $extra);
    $json = json_encode($payload, JSON_UNESCAPED_SLASHES);
    // نوشتن اتمیک تا خواننده (مالک/Cron) هرگز JSON نیمه‌کاره نبیند
    $tmp = STATUS_FILE . '.tmp';
    if (@file_put_contents($tmp, $json . "\n") !== false) {
        @rename($tmp, STATUS_FILE);
    }
}

/** خروج قطعی: لاگ + status + پاک‌سازی staging */
function dieDeploy(int $code, string $result, string $msg, string $sha = '', string $tag = ''): void
{
    logLine("FAIL($code) $msg");
    writeStatus($result, $code, $sha, $tag);
    exit($code);
}

function rrmdir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($it as $f) {
        $f->isDir() && !$f->isLink() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
    }
    @rmdir($dir);
}

function copyTree(string $src, string $dst): void
{
    if (!is_dir($src)) {
        return;
    }
    if (!is_dir($dst)) {
        mkdir($dst, 0755, true);
    }
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($src, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );
    foreach ($it as $f) {
        $rel = substr($f->getPathname(), strlen($src) + 1);
        $target = $dst . '/' . $rel;
        if ($f->isDir()) {
            if (!is_dir($target)) {
                mkdir($target, 0755, true);
            }
        } else {
            $tdir = dirname($target);
            if (!is_dir($tdir)) {
                mkdir($tdir, 0755, true);
            }
            copy($f->getPathname(), $target);
        }
    }
}

function dirSizeBytes(string $dir): int
{
    if (!is_dir($dir)) {
        return 0;
    }
    $total = 0;
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($it as $f) {
        if ($f->isFile()) {
            $total += $f->getSize();
        }
    }
    return $total;
}

// ---------- HTTP (curl یا streams — بدون shell) ----------
function httpsAvailable(): bool
{
    if (function_exists('curl_init')) {
        return true;
    }
    return (bool) ini_get('allow_url_fopen') && in_array('https', stream_get_wrappers(), true);
}

function apiHeaders(): array
{
    $headers = ['Accept: application/vnd.github+json', 'User-Agent: ' . UA];
    $token = getenv('GITHUB_TOKEN');
    if ($token !== false && $token !== '') {
        $headers[] = 'Authorization: Bearer ' . $token; // فقط env؛ هرگز آرگومان/لاگ
    }
    return $headers;
}

/** GET و خواندن بدنهٔ کامل. بازگشت: ['status'=>int, 'body'=>string, 'err'=>string] */
function httpGetBody(string $url, array $headers, int $timeout): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 30,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_USERAGENT => UA,
        ]);
        $body = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($body === false) {
            return ['status' => 0, 'body' => '', 'err' => $err !== '' ? $err : 'curl failed'];
        }
        return ['status' => $status, 'body' => (string) $body, 'err' => ''];
    }
    $ctx = stream_context_create(['http' => [
        'method' => 'GET',
        'header' => implode("\r\n", $headers),
        'timeout' => $timeout,
        'follow_location' => 1,
        'max_redirects' => 5,
        'ignore_errors' => true,
    ]]);
    $body = @file_get_contents($url, false, $ctx);
    $status = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d+)#', $h, $m)) {
            $status = (int) $m[1]; // آخرین خط وضعیت = پس از ریدایرکت‌ها
        }
    }
    if ($body === false) {
        return ['status' => $status, 'body' => '', 'err' => 'request failed (allow_url_fopen/openssl؟)'];
    }
    return ['status' => $status, 'body' => $body, 'err' => ''];
}

/** دانلود باینری به فایل. بازگشت: ['ok'=>bool, 'status'=>int, 'bytes'=>int, 'err'=>string] */
function httpDownload(string $url, array $headers, string $dest, int $timeout): array
{
    if (function_exists('curl_init')) {
        $out = @fopen($dest, 'wb');
        if ($out === false) {
            return ['ok' => false, 'status' => 0, 'bytes' => 0, 'err' => 'cannot open dest'];
        }
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_FILE => $out,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 30,
            CURLOPT_FAILONERROR => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_USERAGENT => UA,
        ]);
        $ok = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        fclose($out);
        $bytes = is_file($dest) ? (int) filesize($dest) : 0;
        if ($ok === false) {
            return ['ok' => false, 'status' => $status, 'bytes' => $bytes, 'err' => $err !== '' ? $err : 'curl failed'];
        }
        return ['ok' => true, 'status' => $status, 'bytes' => $bytes, 'err' => ''];
    }
    $ctx = stream_context_create(['http' => [
        'method' => 'GET',
        'header' => implode("\r\n", $headers),
        'timeout' => $timeout,
        'follow_location' => 1,
        'max_redirects' => 5,
        'ignore_errors' => true,
    ]]);
    $in = @fopen($url, 'rb', false, $ctx);
    if ($in === false) {
        return ['ok' => false, 'status' => 0, 'bytes' => 0, 'err' => 'open failed'];
    }
    $status = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d+)#', $h, $m)) {
            $status = (int) $m[1];
        }
    }
    $out = @fopen($dest, 'wb');
    if ($out === false) {
        fclose($in);
        return ['ok' => false, 'status' => $status, 'bytes' => 0, 'err' => 'cannot open dest'];
    }
    $bytes = 0;
    $failed = false;
    while (!feof($in)) {
        $chunk = fread($in, 8192);
        if ($chunk === false) {
            $failed = true;
            break;
        }
        $bytes += strlen($chunk);
        if ($bytes > MAX_DOWNLOAD_BYTES) {
            $failed = true;
            break;
        }
        fwrite($out, $chunk);
    }
    fclose($in);
    fclose($out);
    if ($failed || $status < 200 || $status >= 300) {
        return ['ok' => false, 'status' => $status, 'bytes' => $bytes, 'err' => 'http ' . $status];
    }
    return ['ok' => true, 'status' => $status, 'bytes' => $bytes, 'err' => ''];
}

// ---------- استخراج tar.gz (خالص PHP — بدون shell/phar) ----------
function readExactGz($fp, int $n): ?string
{
    $buf = '';
    while (strlen($buf) < $n) {
        $chunk = gzread($fp, $n - strlen($buf));
        if ($chunk === false || $chunk === '') {
            break;
        }
        $buf .= $chunk;
    }
    if ($buf === '') {
        return ''; // EOF تمیز
    }
    return strlen($buf) === $n ? $buf : null; // نیمه‌کاره = خراب
}

function safeRelPath(string $name): bool
{
    if ($name === '' || $name[0] === '/' || strpos($name, "\0") !== false) {
        return false;
    }
    foreach (explode('/', $name) as $seg) {
        if ($seg === '..') {
            return false;
        }
    }
    return true;
}

/**
 * استخراج tar.gz در $destDir فقط با مسیرهای امن (بدون ..، بدون لینک/دستگاه).
 * خطای هر نوع غیرمنتظره = RuntimeException (پاسخ‌دهنده به 66 invalid_archive).
 */
function untarGz(string $gzPath, string $destDir): void
{
    $fp = @gzopen($gzPath, 'rb');
    if ($fp === false) {
        throw new RuntimeException('gzopen failed');
    }
    $overrideName = null;
    try {
        while (true) {
            $hdr = readExactGz($fp, 512);
            if ($hdr === '') {
                break; // EOF
            }
            if ($hdr === null) {
                throw new RuntimeException('partial header');
            }
            if (trim($hdr, "\0") === '') {
                break; // بلوک صفر = پایان آرشیو
            }
            $sizeRaw = substr($hdr, 124, 12);
            if ($sizeRaw === '' || (ord($sizeRaw[0]) & 0x80) !== 0) {
                throw new RuntimeException('unsupported size field'); // base-256 نداریم
            }
            $size = (int) octdec(trim($sizeRaw));
            $type = substr($hdr, 156, 1);
            if ($type === "\0" || $type === '') {
                $type = '0';
            }
            $mode = (int) octdec(trim(substr($hdr, 100, 8)));

            // نام: pax/GNU-longname (فقط برای ورودی بعدی) سپس ustar prefix+name
            $rawName = explode("\0", substr($hdr, 0, 100))[0];
            $name = $overrideName;
            $overrideName = null;
            if ($name === null) {
                $magic = substr($hdr, 257, 5);
                $prefix = trim(substr($hdr, 345, 155), "\0");
                $name = ($magic === 'ustar' && $prefix !== '') ? $prefix . '/' . $rawName : $rawName;
            }

            $blockBytes = (int) (ceil($size / 512) * 512);

            if ($type === 'L' || $type === 'x') { // نام بلند GNU یا pax → برای ورودی بعدی
                $data = readExactGz($fp, $blockBytes);
                if ($data === null) {
                    throw new RuntimeException('partial metadata');
                }
                if ($type === 'L') {
                    $overrideName = rtrim($data, "\0");
                } elseif (preg_match('/\bpath=([^\n]+)/', $data, $m)) {
                    $overrideName = $m[1];
                }
                continue;
            }
            if ($type === 'g') { // pax سراسری — نادیده
                $pad = readExactGz($fp, $blockBytes);
                if ($pad === null) {
                    throw new RuntimeException('partial global header');
                }
                continue;
            }
            if ($type === '1' || $type === '2' || $type === '3' || $type === '4' || $type === '6' || $type === '7') {
                throw new RuntimeException('link/device entries are not allowed: ' . $name);
            }
            if (!safeRelPath($name)) {
                throw new RuntimeException('unsafe path: ' . $name);
            }
            $target = rtrim($destDir, '/') . '/' . $name;

            if ($type === '5') { // دایرکتوری
                if (!is_dir($target) && !@mkdir($target, 0755, true) && !is_dir($target)) {
                    throw new RuntimeException('mkdir failed: ' . $name);
                }
                $pad = readExactGz($fp, $blockBytes);
                if ($pad === null) {
                    throw new RuntimeException('partial dir data');
                }
                continue;
            }
            if ($type !== '0') {
                throw new RuntimeException('unsupported tar type ' . $type . ' for ' . $name);
            }

            // فایل عادی: نوشتن تکه‌تکه + پدینگ بلوک
            $parent = dirname($target);
            if (!is_dir($parent) && !@mkdir($parent, 0755, true) && !is_dir($parent)) {
                throw new RuntimeException('mkdir failed: ' . $parent);
            }
            $out = @fopen($target, 'wb');
            if ($out === false) {
                throw new RuntimeException('open failed: ' . $name);
            }
            $remaining = $size;
            $padLeft = $blockBytes - $size;
            while ($remaining > 0) {
                $want = min(8192, $remaining);
                $chunk = readExactGz($fp, $want);
                if ($chunk === null || strlen($chunk) !== $want) {
                    fclose($out);
                    throw new RuntimeException('partial file data: ' . $name);
                }
                fwrite($out, $chunk);
                $remaining -= $want;
            }
            fclose($out);
            if ($padLeft > 0) {
                $pad = readExactGz($fp, $padLeft);
                if ($pad === null) {
                    throw new RuntimeException('partial padding: ' . $name);
                }
            }
            @chmod($target, ($mode & 0111) !== 0 ? 0755 : 0644);
        }
    } finally {
        gzclose($fp);
    }
}

// ---------- حذف خط Cron خودِ این اسکریپت (بهترین تلاش — بدون shell) ----------
/**
 * @return bool true اگر پس از این فراخوانی هیچ خطی از crontab به deploy_bootstrap.php اشاره نکند
 *              (یا crontab اصلاً یافت نشود → false با لاگ راهنمای حذف دستی)
 */
function attemptCronRemoval(): bool
{
    $candidates = [];
    $envFile = getenv('DEPLOY_CRONTAB_FILE');
    if ($envFile !== false && $envFile !== '') {
        $candidates[] = $envFile; // حالت تست: فقط همین مسیر (به crontab واقعی دست نمی‌زند)
    } else {
        $user = getenv('USER');
        if ($user === false || $user === '') {
            $user = get_current_user(); // مالک فایل اسکریپت = کاربر دامنه
        }
        if ($user !== false && $user !== '' && $user !== 'root') {
            $candidates[] = '/var/spool/cron/crontabs/' . $user;
            $candidates[] = '/var/spool/cron/' . $user;
        }
    }
    $found = false;
    $stillHasLine = false;
    foreach (array_unique($candidates) as $path) {
        if (!is_file($path) || !is_readable($path)) {
            continue;
        }
        $found = true;
        $orig = @file_get_contents($path);
        if ($orig === false) {
            $stillHasLine = true;
            continue;
        }
        $kept = [];
        $removed = 0;
        foreach (preg_split("/\r?\n/", $orig) as $line) {
            if (strpos($line, 'deploy_bootstrap.php') !== false) {
                $removed++;
                continue;
            }
            $kept[] = $line;
        }
        if ($removed === 0) {
            continue; // از قبل تمیز است
        }
        if (@file_put_contents($path, implode("\n", $kept)) === false) {
            $stillHasLine = true;
            logLine("WARN: نتوانستم crontab را ویرایش کنم: $path — حذف دستی در DirectAdmin لازم است");
            continue;
        }
        logLine("cron removed: $removed خط مربوط به deploy_bootstrap.php از $path حذف شد");
    }
    if (!$found) {
        logLine('cron: فایل crontab یافت نشد — اگر خط Cron هنوز هست، در DirectAdmin حذف کنید');
        return false;
    }
    return !$stillHasLine;
}

// ---------- پیش‌نیازسنج (--check) ----------
function runCheck(): int
{
    $fail = 0;
    $say = function (bool $ok, string $label, string $hint = '') use (&$fail): void {
        echo ($ok ? 'ok   : ' : 'FAIL : ') . $label . ($ok || $hint === '' ? '' : ' — ' . $hint) . "\n";
        if (!$ok) {
            $fail++;
        }
    };
    $ver = PHP_VERSION;
    $say(version_compare($ver, '7.4.0', '>='), "PHP >= 7.4 (now: $ver)");
    $say(extension_loaded('json'), 'ext-json');
    $say(extension_loaded('zlib'), 'ext-zlib (استخراج tar.gz)');
    $https = function_exists('curl_init')
        ? 'ext-curl'
        : (((bool) ini_get('allow_url_fopen') && in_array('https', stream_get_wrappers(), true))
            ? 'allow_url_fopen + ext-openssl'
            : '');
    $say($https !== '', 'دسترسی HTTPS به api.github.com', 'ext-curl یا allow_url_fopen=On با ext-openssl');
    if ($https !== '') {
        echo "info : روش HTTPS: $https\n";
    }
    $say(is_writable(APP_ROOT) || @mkdir(APP_ROOT . '/var', 0755, true) || is_dir(APP_ROOT . '/var'),
        'نوشتن در ریشهٔ دامنه (ساخت var/)');
    $target = is_file(TARGET_FILE) ? json_decode((string) @file_get_contents(TARGET_FILE), true) : null;
    $sha = is_array($target) ? (string) ($target['sha'] ?? '') : '';
    echo ($sha !== '' && preg_match('/^[0-9a-f]{40}$/', $sha) ? 'ok   : ' : 'info : ')
        . 'deploy_target.json: ' . ($sha !== '' ? 'sha=' . $sha : 'غایب/نامعتبر (برای فرمان بدون آرگومان لازم است)') . "\n";
    echo $fail === 0 ? "RESULT: READY\n" : "RESULT: NOT READY ($fail مورد ناموفق)\n";
    return $fail === 0 ? EX_OK : 1;
}

// ---------- ورودی‌ها ----------
function usageText(): string
{
    return "usage:\n"
        . "  /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php\n"
        . "      (SHA از deploy_target.json کنار فایل: {\"sha\":\"<40hex>\"})\n"
        . "  /usr/local/bin/php .../deploy_bootstrap.php SHA=<40hex> [TAG=release-<40hex>] [RELEASE=owner/repo] [--force]\n"
        . "  /usr/local/bin/php .../deploy_bootstrap.php --rollback | --status | --check | --help\n";
}

// ---------- اجرای اصلی ----------
if (!ensureDirs()) {
    fwrite(STDERR, "ERROR: ساخت var/ ممکن نشد (مجوز نوشتن دامنه را بررسی کنید)\n");
    exit(EX_CONFIG);
}

$args = array_slice($argv ?? [], 1);
$optSha = null;
$optTag = null;
$optRepo = null;
$doRollback = false;
$doStatus = false;
$doCheck = false;
$doHelp = false;
$force = false;
foreach ($args as $a) {
    if ($a === '--rollback') {
        $doRollback = true;
    } elseif ($a === '--status') {
        $doStatus = true;
    } elseif ($a === '--check') {
        $doCheck = true;
    } elseif ($a === '--help' || $a === '-h') {
        $doHelp = true;
    } elseif ($a === '--force') {
        $force = true;
    } elseif (strpos($a, 'SHA=') === 0) {
        $optSha = substr($a, 4);
    } elseif (strpos($a, 'TAG=') === 0) {
        $optTag = substr($a, 4);
    } elseif (strpos($a, 'RELEASE=') === 0 || strpos($a, 'REPO=') === 0) {
        $optRepo = substr($a, strpos($a, '=') + 1);
    } else {
        fwrite(STDERR, "usage: آرگومان نامعتبر: $a\n" . usageText());
        writeStatus('usage', EX_USAGE);
        exit(EX_USAGE);
    }
}

if ($doHelp) {
    echo usageText();
    exit(EX_OK);
}
if ($doCheck) {
    exit(runCheck());
}
if ($doStatus) {
    echo is_file(STATUS_FILE) ? (string) file_get_contents(STATUS_FILE) : "{\"result\":\"none\"}\n";
    exit(EX_OK);
}

// ---------- قفل اجرای همزمان ----------
$lockFp = @fopen(LOCK_FILE, 'c');
if ($lockFp === false || !flock($lockFp, LOCK_EX | LOCK_NB)) {
    logLine('SKIP: lock held (اجرای همزمان) — نسخهٔ جاری دست‌نخورده');
    exit(EX_TEMPFAIL);
}

$cleanupStaging = null; // callable ثبت‌شده در ادامه

if ($doRollback) {
    // ---------- rollback ----------
    logLine('ROLLBACK آغاز');
    $prevSrc = APP_ROOT . '/app/src.prev';
    $prevWeb = APP_ROOT . '/public_html.prev';
    if (!is_dir($prevSrc) || !is_dir($prevWeb)) {
        dieDeploy(EX_CONFIG, 'rollback_failed', 'نسخهٔ قبلی (.prev) موجود نیست');
    }
    // uploads فعلی (شامل فایل‌های بعد از آخرین انتشار) قبل از جابه‌جایی نگه داشته می‌شود
    $keepUploads = STAGING_ROOT . '/uploads.keep.' . getmypid();
    rrmdir($keepUploads);
    $curUploads = APP_ROOT . '/public_html/uploads';
    if (is_dir($curUploads)) {
        copyTree($curUploads, $keepUploads);
    }
    $done = []; // جفت‌های موفق [from, to] برای واگردانی
    $swapBack = function (string $from, string $to) use (&$done): bool {
        $tmp = $to . '.rollback_tmp';
        if (!is_dir($from) || !@rename($from, $tmp)) {
            return false;
        }
        if (!@rename($to, $from)) {
            @rename($tmp, $from); // تلاش برای بازگردانی همان وضعیت
            return false;
        }
        if (!@rename($tmp, $to)) {
            return false;
        }
        $done[] = [$from, $to];
        return true;
    };
    if (!$swapBack(APP_ROOT . '/app/src', $prevSrc) || !$swapBack(APP_ROOT . '/public_html', $prevWeb)) {
        foreach (array_reverse($done) as $pair) {
            @rename($pair[1], $pair[0]);
        }
        rrmdir($keepUploads);
        dieDeploy(EX_ROLLBACK_SWAP, 'rollback_failed', 'خطا در جابه‌جایی rollback');
    }
    // ادغام uploads نسخهٔ جاری داخل نسخهٔ بازگردانده‌شده (فایل جدید از بین نرود)
    if (is_dir($keepUploads)) {
        $restoredUploads = APP_ROOT . '/public_html/uploads';
        if (!is_dir($restoredUploads)) {
            mkdir($restoredUploads, 0755, true);
        }
        copyTree($keepUploads, $restoredUploads);
        rrmdir($keepUploads);
    }
    logLine('ROLLBACK ok (uploads حفظ شد)');
    writeStatus('rollback_ok', EX_OK);
    exit(EX_OK);
}

// ---------- هدف نصب: آرگومان یا deploy_target.json ----------
$sha = $optSha;
$repo = $optRepo;
$tag = $optTag;
if ($sha === null || $sha === '') {
    if (!is_file(TARGET_FILE)) {
        fwrite(STDERR, 'usage: SHA آرگومان نیست و deploy_target.json هم نیست — اول {"sha":"<40hex>"} را بنویسید یا SHA= بدهید' . "\n" . usageText());
        dieDeploy(EX_USAGE, 'usage', 'هدف نصب مشخص نیست (آرگومان SHA= یا deploy_target.json)');
    }
    $cfg = json_decode((string) file_get_contents(TARGET_FILE), true);
    if (!is_array($cfg)) {
        dieDeploy(EX_USAGE, 'usage', 'deploy_target.json خراب است (JSON نامعتبر)');
    }
    $sha = isset($cfg['sha']) ? (string) $cfg['sha'] : '';
    $repo = $repo ?? (isset($cfg['repo']) ? (string) $cfg['repo'] : null);
    $tag = $tag ?? (isset($cfg['tag']) ? (string) $cfg['tag'] : null);
}
if (!preg_match('/^[0-9a-f]{40}$/', (string) $sha)) {
    dieDeploy(EX_USAGE, 'usage', 'SHA باید 40 کاراکتر hex باشد (شاخهٔ متحرک بدون SHA ممنوع)');
}
$repo = $repo ?? DEFAULT_REPO;
if (!preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#', $repo)) {
    dieDeploy(EX_USAGE, 'usage', 'RELEASE باید به شکل owner/repo باشد');
}
$tag = $tag ?? ('release-' . $sha);
if (strpos($tag, $sha) === false) {
    dieDeploy(EX_VALIDATE, 'release_mismatch', "TAG باید شامل SHA دقیق ($sha) باشد — metadata اصالت commit را مشخص نمی‌کند", $sha, $tag);
}

// ---------- idempotency: اگر همین SHA قبلاً نصب شده باشد ----------
$prevStatus = is_file(STATUS_FILE) ? json_decode((string) @file_get_contents(STATUS_FILE), true) : null;
if (
    !$force && is_array($prevStatus)
    && in_array($prevStatus['result'] ?? '', ['ok', 'already_installed'], true)
    && (string) ($prevStatus['sha'] ?? '') === $sha
) {
    logLine("SKIP: already installed sha=$sha (idempotent) — تلاش برای حذف Cron");
    $cronRemoved = attemptCronRemoval();
    writeStatus('already_installed', EX_OK, $sha, $tag, ['cronRemoved' => $cronRemoved]);
    exit(EX_OK);
}

logLine("START sha=$sha tag=$tag repo=$repo" . ($force ? ' force' : ''));

// ---------- دریافت از GitHub Release + trust anchor ----------
$staging = STAGING_ROOT . '/staging.' . getmypid() . '.' . bin2hex(random_bytes(3));
if (!is_dir($staging) && !@mkdir($staging, 0755, true)) {
    dieDeploy(EX_CONFIG, 'staging_failed', 'ساخت staging ممکن نشد');
}
$cleanupStaging = function () use ($staging): void {
    rrmdir($staging);
};

$apiBase = getenv('GITHUB_API_BASE');
if ($apiBase === false || $apiBase === '') {
    $apiBase = 'https://api.github.com';
}
$apiUrl = $apiBase . '/repos/' . $repo . '/releases/tags/' . $tag;
logLine("release lookup $apiUrl");
$lookup = httpGetBody($apiUrl, apiHeaders(), 60);
if ($lookup['err'] !== '' || $lookup['status'] < 200 || $lookup['status'] >= 300) {
    $cleanupStaging();
    dieDeploy(EX_DOWNLOAD, 'release_lookup_failed', "دریافت اطلاعات release از API ممکن نشد ({$lookup['status']}/{$lookup['err']}): $apiUrl", $sha, $tag);
}
$release = json_decode($lookup['body'], true);
if (!is_array($release)) {
    $cleanupStaging();
    dieDeploy(EX_DOWNLOAD, 'release_lookup_failed', 'پاسخ API JSON نیست', $sha, $tag);
}
if ((string) ($release['tag_name'] ?? '') !== $tag) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'release_mismatch', "tag_name پاسخ API با TAG درخواستی نمی‌خواند ($tag)", $sha, $tag);
}
$pkgName = 'hiradbox-' . $sha . '.tar.gz';
$asset = null;
foreach (($release['assets'] ?? []) as $a) {
    if (is_array($a) && (string) ($a['name'] ?? '') === $pkgName) {
        $asset = $a;
        break;
    }
}
if ($asset === null) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'asset_missing', "asset با نام $pkgName در release $tag نیست (نام بسته باید SHA دقیق را داشته باشد)", $sha, $tag);
}
$digest = (string) ($asset['digest'] ?? '');
if (!preg_match('/^sha256:[0-9a-f]{64}$/', $digest)) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'digest_unavailable', 'digest معتبر (sha256) در پاسخ API نیست — تأیید اصالت ممکن نشد؛ نصب متوقف', $sha, $tag);
}
$dlUrl = (string) ($asset['browser_download_url'] ?? '');
if ($dlUrl === '') {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'asset_missing', 'browser_download_url در پاسخ API نیست', $sha, $tag);
}
logLine("release asset: $pkgName digest=$digest");

$tarPath = $staging . '/release.tar.gz';
$dl = httpDownload($dlUrl, apiHeaders(), $tarPath, 300);
if (!$dl['ok'] || $dl['bytes'] < MIN_DOWNLOAD_BYTES) {
    $cleanupStaging();
    dieDeploy(EX_DOWNLOAD, 'download_failed', 'دانلود asset ناموفق/نیمه‌کاره — نسخهٔ جاری دست‌نخورده', $sha, $tag);
}
$actual = 'sha256:' . hash_file('sha256', $tarPath);
if ($actual !== $digest) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'checksum_mismatch', 'sha256 دانلود با digest ثبت‌شده در API گیت‌هاب (trust anchor مستقل) نمی‌خواند', $sha, $tag);
}
logLine('checksum ok (verified against GitHub API digest)');

// ---------- استخراج + اعتبارسنجی ----------
$extractDir = $staging . '/extract';
@mkdir($extractDir, 0755, true);
try {
    untarGz($tarPath, $extractDir);
} catch (RuntimeException $e) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'invalid_archive', 'tar سالم نیست/ساختار نامعتبر: ' . $e->getMessage() . ' — staging حذف شد', $sha, $tag);
}

$topDirs = [];
$entries = @scandir($extractDir) ?: [];
foreach ($entries as $e) {
    if ($e !== '.' && $e !== '..' && is_dir($extractDir . '/' . $e)) {
        $topDirs[] = $e;
    }
}
if (count($topDirs) === 0) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'invalid_archive', 'ساختار archive نامعتبر', $sha, $tag);
}
$rootName = $topDirs[0];
if ($rootName !== 'hiradbox-' . $sha) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'sha_mismatch', 'نام ریشهٔ archive دقیقاً hiradbox-' . $sha . ' نیست: ' . $rootName, $sha, $tag);
}
$rootDir = $extractDir . '/' . $rootName;
$newSrc = $rootDir . '/netafraz/app/src';
$newWeb = $rootDir . '/netafraz/public_html';
foreach ([
    $newSrc . '/bootstrap.php',
    $newWeb . '/api.php',
    $newWeb . '/.htaccess',
    $newWeb . '/index.html',
] as $sig) {
    if (!is_file($sig)) {
        $cleanupStaging();
        dieDeploy(EX_VALIDATE, 'missing_signature', 'فایل امضایی یافت نشد: ' . substr($sig, strlen($rootDir) + 1), $sha, $tag);
    }
}

$index = (string) file_get_contents($newWeb . '/index.html');
if (strpos($index, PLACEHOLDER_TOKEN) !== false) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'placeholder_rejected', 'index.html هنوز placeholder است — منبع خام نصب نمی‌شود؛ ابتدا npm run release:package بسازید', $sha, $tag);
}
if (!preg_match('#assets/[A-Za-z0-9._-]+\.js#', $index)) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'missing_assets', 'index.html به asset واقعی (assets/*.js) ارجاع نمی‌دهد — build انجام نشده است', $sha, $tag);
}
$assetJs = glob($newWeb . '/assets/*.js') ?: [];
if (count($assetJs) < 1) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'missing_assets', 'فایل assets/*.js در بسته وجود ندارد — build انجام نشده است', $sha, $tag);
}

$manifestPath = $rootDir . '/MANIFEST.sha256';
if (!is_file($manifestPath)) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'missing_manifest', 'MANIFEST.sha256 داخل بسته نیست — نصب متوقف شد', $sha, $tag);
}
$manifestLines = array_filter(explode("\n", (string) file_get_contents($manifestPath)), 'strlen');
$checked = 0;
foreach ($manifestLines as $line) {
    // فرمت sha256sum: <hash>  ./path
    if (!preg_match('/^([0-9a-f]{64})  (.+)$/', $line, $m)) {
        $cleanupStaging();
        dieDeploy(EX_VALIDATE, 'manifest_mismatch', 'خط نامعتبر در MANIFEST: ' . substr($line, 0, 40), $sha, $tag);
    }
    $rel = $m[2];
    if (strpos($rel, './') === 0) {
        $rel = substr($rel, 2);
    }
    if (!safeRelPath($rel)) {
        $cleanupStaging();
        dieDeploy(EX_VALIDATE, 'manifest_mismatch', 'مسیر ناامن در MANIFEST: ' . $rel, $sha, $tag);
    }
    $file = $rootDir . '/' . $rel;
    if (!is_file($file) || hash_file('sha256', $file) !== $m[1]) {
        $cleanupStaging();
        dieDeploy(EX_VALIDATE, 'manifest_mismatch', 'دستکاری/خرابی فایل‌ها با MANIFEST نمی‌خواند: ' . $rel . ' — نصب متوقف شد', $sha, $tag);
    }
    $checked++;
}
logLine("manifest ok ($checked فایل تأیید شد)");

$totalSize = dirSizeBytes($newSrc) + dirSizeBytes($newWeb);
if ($totalSize < MIN_SIZE_BYTES) {
    $cleanupStaging();
    dieDeploy(EX_VALIDATE, 'too_small', 'حجم release غیرمنطقی است (' . (int) ($totalSize / 1024) . 'KB)', $sha, $tag);
}

// ---- حفظ uploads موجود در public_html/uploads ----
$curWeb = APP_ROOT . '/public_html';
if (is_dir($curWeb . '/uploads')) {
    copyTree($curWeb . '/uploads', $newWeb . '/uploads');
    logLine('uploads فعلی در بستهٔ جدید ادغام شد');
}

// ---------- swap اتمیک با rollback فوری ----------
$failStage = getenv('TEST_FAIL_STAGE');
logLine('swap آغاز (src ' . (int) ($totalSize / 1024) . 'KB)');
$done = []; // جفت‌های موفق [from, to]
$restoreAll = function () use (&$done): void {
    foreach (array_reverse($done) as $pair) {
        @rename($pair[1], $pair[0]);
    }
};
$movePair = function (string $from, string $to) use (&$done): bool {
    if (!is_dir($from) || !@rename($from, $to)) {
        return false;
    }
    $done[] = [$from, $to];
    return true;
};

rrmdir(APP_ROOT . '/app/src.prev');
rrmdir(APP_ROOT . '/public_html.prev');

$stage1 = $movePair(APP_ROOT . '/app/src', APP_ROOT . '/app/src.prev');
$stage2 = false;
if ($stage1 && $failStage !== 'after_src_prev') {
    $stage2 = $movePair($newSrc, APP_ROOT . '/app/src');
}
if (!$stage1 || !$stage2) {
    $restoreAll();
    $cleanupStaging();
    dieDeploy(EX_SWAP, 'swap_failed', 'خطا در جابه‌جایی app/src — rollback شد', $sha, $tag);
}
$stage3 = $movePair(APP_ROOT . '/public_html', APP_ROOT . '/public_html.prev');
$stage4 = false;
if ($stage3 && $failStage !== 'after_web_prev') {
    $stage4 = $movePair($newWeb, APP_ROOT . '/public_html');
}
if (!$stage3 || !$stage4) {
    $restoreAll();
    $cleanupStaging();
    dieDeploy(EX_SWAP, 'swap_failed', 'خطا در جابه‌جایی public_html — هر دو برگردانده شد (uploads دست‌نخورده)', $sha, $tag);
}

$cleanupStaging();
logLine("OK sha=$sha (prev نگه داشته شد: app/src.prev + public_html.prev؛ uploads حفظ شد)");
$cronRemoved = attemptCronRemoval();
writeStatus('ok', EX_OK, $sha, $tag, ['cronRemoved' => $cronRemoved]);
exit(EX_OK);
