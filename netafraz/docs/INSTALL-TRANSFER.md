# راهنمای نصب، انتقال، پشتیبان‌گیری و بازگردانی hiradbox (نسخهٔ PHP/MariaDB)

> این راهنما برای **مالک هاست** است؛ همهٔ کارها را خودتان در DirectAdmin انجام می‌دهید.
> هیچ رمز یا دسترسی‌ای را در چت، ایمیل یا تیکت با کسی به اشتراک نگذارید.
> مسیرهای نمونه با `~/` شروع شده‌اند و معادل `home/username/` در DirectAdmin هستند.

---

## ۰. پیش‌نیازها

| مورد | حداقل | توضیح |
|---|---|---|
| PHP | 8.1 (پیشنهادی 8.3+) | با `pdo_mysql` و `mbstring`؛ نسخهٔ دقیق را از phpMyAdmin یا `php -v` در Terminal بخوانید و یادداشت کنید |
| MariaDB/MySQL | 10.2+ | نسخهٔ MySQL5.7 هم می‌شود اما MariaDB توصیه می‌شود |
| دسترسی Terminal | دارد | برای Cron و دستورهای این راهنما |
| دامنه/زیردامنه | آماده | برای تست اولیه یک زیردامنهٔ staging پیشنهاد می‌شود |

---

## ۱. نصب اولیه

### ۱.۱. ساختار پوشه‌ها در هاست

```
~/app/                        ← در DirectAdmin: /home/USER/domains/DOMAIN (والد public_html)
├── deploy_bootstrap.php      ← ورودی Cron (فایل پایدار؛ فرمان واقعی در بند ۲.۱)
├── deploy_target.json        ← هدف انتشار {"sha":"<40hex>"} (شما می‌سازید؛ فقط همین)
├── deploy/run-release.sh     ← ابزار جایگزین/دستی انتشار (بخشی از release نیست)
├── app/
│   ├── src/                  ← کد PHP (جایگزین‌شدنی هنگام انتشار)
│   ├── config/
│   │   ├── config.example.php  ← نمونه (در مخزن)
│   │   └── config.local.php    ← تنظیمات واقعی شما (هرگز جایگزین/حذف نمی‌شود)
│   └── var/                  ← لاگ، status، قفل (غیرعمومی)
└── public_html/              ← ریشهٔ وب (جایگزین‌شدنی — به‌جز uploads)
    ├── api.php               ← فرانت‌کنترل API
    ├── .htaccess             ← rewrite قواعد وب
    ├── index.html            ← فقط از بستهٔ build‌شده (placeholder رد می‌شود)
    ├── assets/               ← خروجی build فرانت‌اند (Vite)
    └── uploads/              ← آپلودهای کاربران؛ در هر انتشار/rollback حفظ می‌شود
```

### ۱.۲. آپلود فایل‌ها

1. آخرین نسخهٔ تأییدشده را از GitHub دانلود کنید (ZIP یا clone از طریق Terminal).
2. محتوای `netafraz/app/src` را در `~/app/app/src` و `netafraz/public_html` را در `~/app/public_html` بگذارید.
3. فایل‌های انتشار را کپی کنید:
   ```bash
   # ورودی Cron — دقیقاً در ریشهٔ دامنه (فرمان بند ۲.۱):
   cp netafraz/deploy/deploy_bootstrap.php /home/USER/domains/DOMAIN/deploy_bootstrap.php
   # ابزار جایگزین/دستی:
   mkdir -p ~/app/deploy
   cp netafraz/deploy/run-release.sh ~/app/deploy/
   chmod +x ~/app/deploy/run-release.sh
   ```
4. فایل‌هایی که نباید از مخزن بیایند را خودتان می‌سازید: `config.local.php` (بند ۱.۴).

### ۱.۳. ساخت دیتابیس و اجرای SQL (فقط مالک)

1. در DirectAdmin → **MySQL Databases** یک دیتابیس بسازید (مثلاً `hiradbox`) و یک کاربر با رمز قوی بسازید و هر دو را به هم متصل کنید.
2. رمز کاربر دیتابیس را در جای امنی (مدیریت رمز مخزن/محیطی) نگه دارید؛ **در هیچ فایل مخزن، لاگ یا چتی قرار ندهید**.
3. از phpMyAdmin (یا Terminal) به ترتیب فایل‌های `migrations-mariadb/` را روی همان دیتابیس اجرا کنید:
   ```
   0001_initial_schema.sql
   0002_seed_settings.sql
   0003_primary_account_permissions.sql
   0004_order_pricing.sql
   0005_independent_board_rates_and_waste.sql
   0006_employer_confirmed_defaults.sql
   0007_quote_pricing_overrides.sql
   0008_mold_cost_on_board_rate.sql
   0009_cover_sheet_sizes.sql
   ```
   phpMyAdmin: انتخاب دیتابیس → تب Import → انتخاب فایل → Go (به‌ترتیب، نه بار). روی دیتابیس production موجود، فقط `0006`، `0007`، `0008` و `0009` را یک‌بار اجرا کنید.
   ⚠️ اجرای SQL فقط روی دیتابیس **خودتان**؛ این فایل‌ها را هرگز به دیتابیس دیگری وصل نکنید.
4. پس از اجرا، جدول‌های `users`, `sessions`, `customers`, `board_rates`, `cover_rates`, `app_settings`, `quotes`, `quote_snapshots`, `audit_logs`, `login_attempts`, `counters` و `cover_sheet_sizes` باید موجود باشند.

### ۱.۴. تنظیمات (`~/app/app/config/config.local.php`)

از `config.example.php` شروع کنید و مقادیر زیر را عوض کنید:

```php
return [
    'environment'          => 'production',
    'db' => [
        'host'     => 'localhost',          // یا هاست دیتابیس DirectAdmin
        'port'     => 3306,
        'database' => 'hiradbox',
        'username' => 'hiradbox_user',
        'password' => '«رمز دیتابیس»',
        'charset'  => 'utf8mb4',
    ],
    'sessionSecret' => '«یک رشتهٔ تصادفی ۶۴ کاراکتری»',  // مثلاً خروجی: openssl rand -hex 32
    'company' => [
        'name'        => 'کارخانهٔ شما',
        'phone'       => '021-…',
        'address'     => '…',
        'nationalId'  => '…',
        'note'        => '…',
    ],
    'allowedOrigins' => ['https://your-domain.com'],
];
```

- `sessionSecret`: در Terminal بسازید و مستقیم داخل فایل بگذارید؛ هرگز در مخزن commit نکنید.
- `allowedOrigins`: دامنه‌ای که فرانت‌اند از آن سرو می‌شود (پروتکل + دامنه بدون `/`).

### ۱.۵. مجوزها و دسترسی فایل‌ها

```bash
# مالک فایل‌ها (نام کاربری DirectAdmin خودتان)
chown -R myuser:myuser ~/app
# کد قابل خواندن، دایرکتوری‌ها قابل اجرا
find ~/app -type d -exec chmod 755 {} \;
find ~/app -type f -exec chmod 644 {} \;
# فقط مسیرهایی که PHP باید در بنویسد
chmod 750 ~/app/app/var ~/app/public_html/uploads
chmod 640 ~/app/app/config/config.local.php
# محافظت: هیچ‌چیز حساسی نباید در public_html باشد
ls ~/app/public_html/   # فقط api.php، .htaccess، index.html، assets/
```

### ۱.۶. راه‌اندازی اولیهٔ حساب

1. دامنه را باز کنید: `https://your-domain.com/api/health` باید `{"ok":true,...}` برگرداند.
2. نخستین بار که باز می‌کنید، صفحهٔ **راه‌اندازی اولیه** ظاهر می‌شود: نام، نام کاربری و رمز مدیر اصلی را وارد کنید.
3. پس از ساخت، همیشه از صفحهٔ ورود استفاده کنید؛ مسیر راه‌اندازی قفل می‌شود.

### ۱.۷. (اختیاری) Cron برای به‌روزرسانی

**محدودیت احراز هویت (دقیق):** اسکریپت انتشار هیچ توکن/رمزی ندارد و نمی‌تواند از
مخزن خصوصی دانلود کند. بنابراین:

- **مخزن عمومی**: دانلود مستقیم ممکن است — اما فقط «بستهٔ build‌شده» پذیرفته می‌شود
  (منبع خام/placeholder رد می‌شود؛ بند ۲.۱).
- **مخزن خصوصی**: دانلود در کار نیست. راه امن **تنها** روش بند ۲.۴ است:
  بسته را خودتان می‌سازید و روی هاست آپلود می‌کنید و با `PACKAGE=` نصب می‌کنید.
- **هیچ توکنی** در URL، فرمان Cron، لاگ، فایل مخزن یا چت قرار ندهید و از کسی نخواهید.

**مدل انتشار: Cron یک‌باره** — فقط در زمان انتشار، یک خط **هر دقیقه** در DirectAdmin →
Cron اضافه کنید؛ پس از دیدن `result=ok` (و پیام `NEXT`) **همان job را از پنل DirectAdmin
دستی حذف کنید**. `deploy_bootstrap.php` عمداً هیچ فایل crontabی را نمی‌خواند/نمی‌نویسد و
هیچ خط دیگری از Cronهای شما را حذف یا ویرایش نمی‌کند — حذف job فقط و فقط از پنل است.
فرمان واقعی (بدون آرگومان):

```
* * * * * /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php
```

- **چرا هر دقیقه؟** انتشار حداکثر تا ۱ دقیقه پس از افزودن خط شروع می‌شود؛ خودِ اجرا
  چندثانیه است و اگر با اجرای قبلی هم‌پوشانی شد کد ۷۵ (بی‌خطر، بدون تغییر) می‌گیرید.
- هدف انتشار از `deploy_target.json` کنار فایل خوانده می‌شود (بند ۲.۱)؛ SHA **الزامی** است.
- اجرای تکراری بی‌خطر و بی‌اثر است: اگر همین SHA نصب شده باشد `already_installed`
  برمی‌گردد و فقط دوباره راهنمای حذف job چاپ می‌کند.
- **پس از `ok` حتماً job را حذف کنید — Cron دائمیِ هر-دقیقه‌ای نداشته باشید.**
  جایگزین با بستهٔ از قبل آپلودشده (روش دستی):

```
* * * * * ~/app/deploy/run-release.sh SHA=<۴۰ کاراکتر hex> TAG=vX.Y PACKAGE=$HOME/app/release.tar.gz >/dev/null 2>&1
```

---

## ۲. انتشار نسخهٔ جدید

### ۲.۱. نصب با `deploy_bootstrap.php` — مدل Cron یک‌باره (روش اصلی)

یک فایل PHP پایدار در ریشهٔ دامنه؛ **بدون Bash، بدون افزونهٔ خاص، بدون توکن/رمز**
(مخزن عمومی است). جریان: دریافت بستهٔ Release همان commit از GitHub → اعتبارسنجی →
استخراج در staging → حفظ config و uploads → انتشار امن → ثبت status → حذف Cron.

**پیش‌نیازها — یک‌بار روی هاست بسنجید:**

```bash
/usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php --check
```

| پیش‌نیاز | جزئیات |
|---|---|
| PHP ≥ 7.4 (CLI) | همان `/usr/local/bin-php` DirectAdmin (تست‌شده روی 8.3) |
| `ext-json` + `ext-zlib` | پیش‌فرضِ هر PHP — برای JSON و استخراج tar.gz |
| دسترسی HTTPS | `ext-curl` **یا** `allow_url_fopen=On` + `ext-openssl` |
| نوشتن در ریشهٔ دامنه | برای ساخت `var/` (status/لاگ/قفل/staging) |

هیچ فراخوانی shell، هیچ Bash و هیچ توکنی لازم نیست. `--check` با `RESULT: READY`
خروجی ۰ می‌دهد؛ هر مورد ناموفق را صریح گزارش می‌کند.

**مراحل انتشار (یک‌بار Cron):**

1. فایل را یک‌بار کپی کنید (بند ۱.۲) — در DirectAdmin:
   `/home/USER/domains/DOMAIN/deploy_bootstrap.php`
2. هدف انتشار را بنویسید (کنارِ همین فایل):
   ```bash
   echo '{"sha":"<40hex>"}' > /home/USER/domains/DOMAIN/deploy_target.json
   # repo/tag اختیاری — پیش‌فرض: sarmad9281/hiradbox و release-<sha>
   ```
3. یک خط Cron موقت در DirectAdmin → Cron — **هر دقیقه** (دقیقاً فرمان واقعی، بدون آرگومان):
   ```
   * * * * * /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php
   ```
   (هر دقیقه = شروع انتشار حداکثر تا ۱ دقیقه بعد؛ اجرای هم‌پوشان = کد ۷۵ بی‌خطر.)
4. اجرای بعدی به‌تنهایی: دریافت `release-<sha>` از GitHub API → تأیید `digest`
   (trust anchor مستقل) → دانلود → استخراج در `var/deploy/staging.*` → اعتبارسنجی
   (نام ریشه `hiradbox-<sha>`، فایل‌های امضایی، ردِ placeholder، asset واقعی Vite،
   `MANIFEST.sha256`) → ادغام `public_html/uploads` → swap اتمیک با rollback فوری →
   ثبت `var/status.json` (**بیرون از `public_html`** — غیرعمومی) با
   **`cronRemovalRequired=true`** + چاپ راهنمای حذف job — **PHP هیچ فایل crontabی را
   دستکاری نمی‌کند و هیچ خط دیگری از Cronهای شما را حذف/ویرایش نمی‌کند**.
5. نتیجه را ببینید:
   ```bash
   /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php --status
   # یا: cat /home/USER/domains/DOMAIN/var/status.json
   ```
   `result=ok` = نصب شد (`cronRemovalRequired=true` یعنی **اکنون job موقت را از پنل
   DirectAdmin حذف کنید**)؛ `already_installed` = همین SHA از قبل نصب بود (بی‌اثر).
6. بازگردانی در صورت نیاز:
   ```bash
   /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php --rollback
   ```

**حذف job فقط دستی است:** بلافاصله بعد از `result=ok` (پیام `NEXT` در خروجی)، همین
خط را از DirectAdmin → Cron حذف کنید. اگر جا بماند و دوباره اجرا شود، `already_installed`
هیچ‌چیز را عوض نمی‌کند و فقط دوباره راهنما چاپ می‌کند؛ PHP هرگز خودش سراغ فایل‌های
crontab نمی‌رود (حتی یک خط دیگر از Cronهای شما نباید حذف شود).

| کد | معنی |
|---|---|
| ۰ | موفق / `already_installed` / `--status` / `--check` / `--help` |
| ۶۴ | ورودی/پیکربندی نامعتبر (SHA غلط، بدون هدف، `deploy_target.json` خراب) |
| ۶۵ | `release_lookup_failed` (404/قطع) یا `download_failed` |
| ۶۶ | `release_mismatch`، `asset_missing`، `digest_unavailable`، `checksum_mismatch`، `invalid_archive`، `sha_mismatch`، `missing_signature`، `placeholder_rejected`، `missing_assets`، `missing_manifest`، `manifest_mismatch`، `too_small` |
| ۶۷ | `swap_failed` — هر دو نسخه برگشت، نسخهٔ جاری دست‌نخورده |
| ۶۹ | شکست swap در rollback |
| ۷۵ | اجرای همزمان (بی‌خطر؛ status قبلی دست نمی‌خورد) |
| ۷۸ | `rollback_failed` — نسخهٔ قبلی (`.prev`) موجود نیست |

همهٔ خطاها = **نسخهٔ جاری دست‌نخورده**؛ لاگ: `var/logs/deploy.log`.
تست‌ها: `tests/netafraz-release.test.ts` (سناریوهای `bootstrap:*` — e2e نصب/rollback،
شکست‌های trust anchor، قفل، hook شکست swap، حذف Cron، `--check`) و CI هر push.

### ۲.۲. (جایگزین) ساخت بستهٔ انتشار و نصب با `run-release.sh`

#### جایگزین A — نصب از GitHub Release با `run-release.sh` (بدون آپلود دستی، بدون Node)

بستهٔ هر commit پس از build موفق در CI، به‌عنوان **GitHub Release asset عمومی و
غیرقابل‌تغییر** با نام `hiradbox-<sha>.tar.gz` و برچسب `release-<sha>` منتشر می‌شود
( job `packaging` فقط روی push به `refs/heads/main`؛ push شاخه‌های کاری و PR هرگز release نمی‌سازند). سپس Cron/مالک بدون هیچ
آپلود دستی:

```bash
# نصب دستی/جایگزین (بدون Node؛ فقط curl + sha256sum + tar):
~/app/deploy/run-release.sh SHA=<40hex> RELEASE=sarmad9281/hiradbox
# برچسب پیش‌فرض release-<sha> است؛ TAG دستی فقط اگر بدهید باید شامل همان SHA باشد.

# بازگردانی:
/usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php --rollback   # روش اصلی (بند ۲.۱)
~/app/deploy/run-release.sh --rollback                                        # جایگزین
```

**trust anchor (لایهٔ اثبات اصالت):** `digest = sha256:` ثبت‌شده توسط **GitHub API** برای
همان asset — کانالی کاملاً جدا از خودِ فایل دانلودی (فایل `.sha256` کنارِ همان بسته به
تنهایی اثبات اصالت نیست). نصب بدون digest معتبر از API متوقف می‌شود (`digest_unavailable`).

| کد | نتیجه (زیرمجموعهٔ ۶۴/۶۵/۶۶) |
|---|---|
| ۶۴ | `RELEASE` بدون `owner/repo` یا ترکیب ناسازگار با `PACKAGE`/`URL` |
| ۶۵ | `release_lookup_failed` — پاسخ API (404/قطع) یا `download_failed` |
| ۶۶ | `release_mismatch` (TAG بدون SHA یا tag_name ناهماهنگ)، `asset_missing`، `digest_unavailable`، `checksum_mismatch` |

همهٔ این خطاها = **نسخهٔ جاری دست‌نخورده**. جریان کامل (دانلود → تأیید digest → نصب →
rollback با artifact واقعی) در CI روی هر push با `E2E install from GitHub Release + rollback`
تمرین می‌شود و به‌صورت محلی با mock-GitHub-API تست می‌شود (`tests/netafraz-release.test.ts`).

#### روش جایگزین — دستی با `PACKAGE=` / `URL=`

**گام A — دریافت بستهٔ تأییدشدهٔ همان commit (بدون نیاز به Node روی هاست):**

- **روش پیشنهادی — CI**: بعد از merge، job `packaging` در GitHub Actions روی همان commit
  بسته را می‌سازد و به‌عنوان artifact **`release-package-<sha>`** (۳۰ روز) آپلود می‌کند.
  از صفحهٔ همان workflow run، هر دو فایل را دانلود کنید:
  `hiradbox-<sha>.tar.gz` **و** `hiradbox-<sha>.tar.gz.sha256`.
- جایگزین محلی (Node لازم دارد — نه روی هاست):

```bash
npm ci && npm run release:package
# خروجی: dist-release/hiradbox-<SHA>.tar.gz  +  hiradbox-<SHA>.tar.gz.sha256
# (index.html + assets/*.js روی public_html می‌نشیند؛ placeholder داخل بسته نیست)
```

**گام B — نصب روی هاست** (آپلود **هر دو فایل** tar.gz و tar.gz.sha256 با File Manager، سپس):

```bash
~/app/deploy/run-release.sh SHA=<همان sha> TAG=v2.1.0 PACKAGE=$HOME/app/hiradbox-<sha>.tar.gz
# یا از آدرس عمومی (هر دو فایل کنار هم روی میزبان — بدون احراز هویت):
~/app/deploy/run-release.sh SHA=<همان sha> TAG=v2.1.0 URL=https://example.com/hiradbox-<sha>.tar.gz
```

- خروجی `0` = موفق؛ `75` = اجرای همزمان در جریان است (بی‌خطر، دوباره امتحان کنید).
- هر کد غیرصفر = **نسخهٔ جاری دست‌نخورده** مانده؛ دلیل در `~/app/var/logs/deploy.log` و نتیجه در `~/app/var/status.json`.
- **تأیید رمزنگارانهٔ اتصال به commit** (هر سه لایه): تطبیق `sha256` با فایل `.sha256`
  **جداگانه** (بدون آن نصب متوقف می‌شود — `missing_checksum`)؛ نام ریشهٔ archive دقیقاً
  `hiradbox-<sha>`؛ و بررسی `MANIFEST.sha256` داخل بسته بعد از استخراج (هر ناهماهنگی → کد ۶۶).
- سایر اعتبارسنجی‌ها: سلامت فایل فشرده، حضور `app/src/bootstrap.php` و `public_html/api.php` و `.htaccess`،
  **ردِ placeholder** (`HIRADBOX_PLACEHOLDER`)، **وجود asset واقعی** (`assets/*.js` ارجاع‌شده از index.html)، حجم منطقی.
- **حفظ می‌شوند**: `config.local.php`، `public_html/uploads/` (در موفقیت، شکست حین swap و rollback)، `var/` (لاگ‌ها و status).
- **نگه داشته می‌شود**: نسخهٔ قبلی در `app/src.prev` و `public_html.prev`.

### ۲.۳. بازگردانی (rollback)

```bash
~/app/deploy/run-release.sh --rollback
```

دو پوشهٔ فعلی و `.prev` جابه‌جا می‌شوند؛ status در `var/status.json` با `rollback_ok` ثبت می‌شود.
در صورت نیاز، بعد از rollback دوباره `--rollback` بزنید تا به نسخهٔ منتشرشده برگردید.

### ۲.۴. مخزن خصوصی — روش امن (تنها راه)

چون اسکریپت احراز هویت ندارد، مخزن خصوصی **پشتیبانی دانلود ندارد**. روش امن:

1. روی سیستم خودتان: `npm ci && npm run release:package` → فایل `dist-release/hiradbox-<SHA>.tar.gz`.
2. همان فایل را با File Manager/FTP روی هاست آپلود کنید (مثلاً `~/app/release.tar.gz`).
3. نصب: `~/app/deploy/run-release.sh SHA=<SHA> PACKAGE=$HOME/app/release.tar.gz`
   (می‌توانید همین را در Cron بگذارید و بعد حذفش کنید — بند ۱.۷).

نکته: اگر مراحل ساخت روی سیستم خودتان ممکن نیست، می‌توانید از یک مخزن/میزبان
«عمومی موقت» فقط برای انتشار استفاده کنید — باز هم بدون هیچ توکنی.

---

## ۳. پشتیبان‌گیری و بازگردانی داده

> **انتقال کامل داده از D1 (Cloudflare) به MariaDB**: راهنمای جداگانه و ابزار آن در
> `netafraz/docs/D1-TO-MARIADB.md` + `netafraz/tools/{export-d1.sh,import-d1.php}` است
> (حفظ شناسه‌ها، دادهٔ فارسی، گزارش قبل/بعد، سیاست نشست‌ها: ورود مجدد).

### ۳.۱. پشتیبان (هفته‌ای + قبل از هر انتشار)

از DirectAdmin → **Backup** (یا phpMyAdmin → Export):
- کل دیتابیس را به‌صورت SQL با `utf8mb4` خروجی بگیرید و دانلود کنید.
- پوشهٔ `~/app/public_html/uploads/` را هم جداگانه فشرده کنید.

نمونه با Terminal (اگر mysqldump در دسترس باشد):
```bash
mysqldump --default-character-set=utf8mb4 -u hiradbox_user -p hiradbox | gzip > ~/backup/hiradbox-$(date +%F).sql.gz
tar czf ~/backup/uploads-$(date +%F).tar.gz -C ~/app/public_html uploads
```

### ۳.۲. بازگردانی

1. دیتابیس را از فایل SQL برگردانید (phpMyAdmin → Import، یا `mysql ... < file.sql`).
2. فایل‌های `uploads/` را سر جایشان برگردانید.
3. اگر نسخهٔ کد هم عوض شده، اول کد را با روش بند ۲ بیاورید، بعد داده را.

> دیتابیس و کد باید از یک لحظهٔ سازگار باشند؛ همیشه اول پشتیبان، بعد انتشار.

---

## ۴. عیب‌یابی سریع

| علامت | بررسی |
|---|---|
| `خطای غیرمنتظره‌ای رخ داد` | `~/app/var/logs/app.log` را ببینید؛ معمولاً دیتابیس/config است |
| `500` روی همهٔ مسیرها | `config.local.php` ناقص یا رمز دیتابیس اشتباه |
| `مسیر درخواستی یافت نشد` | `.htaccess` آپلود شده؟ `mod_rewrite` فعال است؟ |
| `توکن امنیتی درخواست معتبر نیست` | صفحه را refresh کنید (CSRF هر نشست تازه است) |
| انتشار شکست خورد | `var/logs/deploy.log` + `var/status.json`؛ نسخهٔ قبلی سر جاست — نگران نباشید |
| حروف فارسی به‌هم‌ریخته | کلاینت/اتصال باید `utf8mb4` باشد (هم import، هم charset اتصال) |

---

## ۵. چک‌لیست امنیتی

- [ ] رمز دیتابیس فقط در `config.local.php` (chmod 640) و جای امن.
- [ ] secret-scan مخزن (درخت + تاریخچه) تمیز است — `netafraz/docs/SECRET-SCAN.md`.
- [ ] قبل از هر انتشار: `deploy_bootstrap.php --check` جواب `RESULT: READY` می‌دهد.
- [ ] `sessionSecret` تصادفی و متفاوت از نمونه.
- [ ] `public_html` فقط فایل‌های عمومی؛ `app/` و `var/` از وب قابل دسترسی نیستند.
- [ ] HTTPS فعال (Let's Encrypt از DirectAdmin).
- [ ] Cron انتشار **فقط** برای مدت انتشار، و بعد حذف.
- [ ] پشتیبان هفتگی دیتابیس + uploads در جایی خارج از هاست (در صورت امکان).
- [ ] به‌روزرسانی‌های امنیتی PHP/MariaDB از مسیر هاست‌دهنده.
