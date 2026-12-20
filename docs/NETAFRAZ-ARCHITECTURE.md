# معماری مقصد — هیرادباکس روی هاست اشتراکی نت‌افراز (DirectAdmin + PHP + MariaDB)

این سند قرارداد پیاده‌سازی TASK-003 است: منبع رفتار، `src/worker/**` (TypeScript/Hono/D1) است
و هدف، یک backend سازگار با PHP روی DirectAdmin با همان قراردادهاست. هیچ منطق محاسباتی،
قیمت‌گذاری، مجوز یا رفتار کاربری تغییر نمی‌کند.

## ۰. وضعیت پیاده‌سازی (به‌روزرسانی پایان TASK-003)

| بند | وضعیت | شاهد |
|---|---|---|
| ۲–۵. چیدمان، جریان درخواست، rewrite، نشست/CSRF/مجوز | ✅ پیاده‌سازی‌شده | `netafraz/app/src/**`، `netafraz/public_html/{api.php,.htaccess}` |
| ۶. مهاجرت‌های MariaDB | ✅ اجرا و تأییدشده روی `hiradbox_test` (FK 1452، CHECK 4025، JSON، utf8mb4_bin، ms-Z) | `migrations-mariadb/0001..0004` |
| هر ۱۱ خانوادهٔ مسیر | ✅ کامل + smoke | health/auth/users/access/customers/rates/settings/audit/dashboard/project-progress/quotes |
| ۷. انتشار Cron | ✅ `netafraz/deploy/{deploy_bootstrap.php,run-release.sh,build-release.sh}` — ورودی Cron = `deploy_bootstrap.php` (PHP خالص، بدون Bash/توکن، فرمان DirectAdmin) با همان قواعد: قفل flock، SHA الزامی، بستهٔ build‌شده، trust anchor = digest API، رد placeholder، asset واقعی، swap اتمیک، حفظ `public_html/uploads` در موفق/شکست/rollback، status/log غیرعمومی، **عدم دستکاری crontab** (حذف job فقط دستی توسط مالک از پنل DirectAdmin + فلگ `cronRemovalRequired` در status) | `tests/netafraz-release.test.ts` — **۳۵ سناریو** (۲۳ run-release + ۱۲ bootstrap با failure injection: قفل، ورودی خراب، دانلود قطع/404/نیمه‌کاره، archive خراب، SHA غلط، فایل امضایی غایب، placeholder، MANIFEST، شکست حین swap، موفقیت + asset واقعی + uploads، rollback، idempotency، **حفظ crontab (اثبات byte-to-byte + بررسی ایستای سورس)**، `--check`) |
| انتقال دادهٔ D1 → MariaDB | ✅ `netafraz/tools/{export-d1.sh,import-d1.php}` — حفظ uuid و فارسی، گزارش قبل/بعد، سیاست نشست = ورود مجدد | راهنما: `netafraz/docs/D1-TO-MARIADB.md` + اجرای دموی محلی با «شکست: 0» |
| ۸. parity | ⚠️ پیاده‌سازی تست محدود است؛ هنوز گیت پذیرش parity نیست | فایل `tests/netafraz-parity.test.ts` پنج سناریوی گروهی دارد، اما فقط با `HIRADBOX_PARITY=1` اجرا می‌شود؛ در `npm test` عادی هر ۵ سناریو skip می‌شوند. پوشش CRUD/مجوزها و همهٔ مسیرهای ۱۱ خانواده کامل نیست؛ تا اجرای مستقلِ تست گسترده، برابری کامل تأییدنشده است |
| برابری فرمول‌ها | ✅ | `tests/netafraz-pricing-parity.test.ts` ۳/۳ + suite سراسری **۱۹۸ passed** |
| راهنمای مالک | ✅ | `netafraz/docs/INSTALL-TRANSFER.md` (نصب/انتقال/پشتیبان/rollback/عیب‌یابی/چک‌لیست امنیتی) |
| موانع تولید (بخش ۹) | ⏳ باقی‌مانده — به تأیید مالک نیاز دارد | نسخهٔ PHP دامنه، زیردامنهٔ staging، دسترسی ZIP، اجرای SQL توسط مالک |

نکته‌های اجرایی و محدودیت‌های ممیزی:
- `npm test` معمولی، گروه تست `tests/netafraz-parity.test.ts` را skip می‌کند مگر `HIRADBOX_PARITY=1` تنظیم شود. برای رفع این شکاف، job مستقل `api-parity` و اسکریپت `scripts/run-netafraz-parity-ci.sh` اضافه شده‌اند تا در CI دو backend و دیتابیس‌های دورریختنی بالا بیایند؛ اجرای موفق این job هنوز باید از GitHub Actions تأیید شود.
- اسکریپت قبلی `tmp/parity/reset.sh` نسخه‌گذاری نشده بود؛ harness جدید دیگر به آن متکی نیست.
- تست parity فعلی پنج سناریوی گروهی دارد و با seed‌کردن از مسیر API، حالا محیط تمیز را آماده می‌کند؛ با این حال، پوشش کاملِ همهٔ endpointها، متدها، سطح‌های مجوز و جریان‌های CRUD را اثبات نمی‌کند. تا گسترش ماتریس و اجرای موفق job در CI، parity کامل **تأیید نشده** است.
- `npm test` در محیط ممیزی نیز به علت نبود PHP CLI با خطای `spawnSync php ENOENT` متوقف شد؛ تست PHP را در این محیط نتوانستم بازتولید کنم.
- `wrangler.jsonc` برای dev محلی به `[vars]` (`SESSION_SECRET`, `HIRADBOX_DEV_MODE`) نیاز دارد؛
  در production از `wrangler secret` استفاده شود.

## ۱. ماتریس نسخه‌ها (تأییدشده/باقی‌مانده)

| جزء | هدف دامنه | تست محلی انجام‌شده | وضعیت |
|---|---|---|---|
| PHP | ≥8.1 (نسخه دقیق دامنه باید توسط مالک تأیید شود — تصویر phpMyAdmin مدرک نیست) | **PHP 8.3.35 (cli)** ساخته‌شده و اجراشده در همین محیط با `pdo_mysql` فعال | محلی ✓ / دامنه: مانع تولید |
| MariaDB | **10.11** (phpMyAdmin مالک 10.11.20 را نشان داده) | **MariaDB 10.11.19** ساخته‌شده از مبدأ و اجراشده در همین محیط | محلی ✓ / دامنه: مالک اجرا می‌کند |
| وب‌سرور | Apache با `mod_rewrite` (پیش‌فرض DirectAdmin) | — | فرض مستندشده؛ راهنمای `.htaccess` در بخش ۴ |

اگر نسخهٔ PHP دامنه بین 8.1 تا 8.3 باشد، کد با هر دو سازگار نگه داشته می‌شود
(از هیچ قابلیتِ فقط-۸.۲+ استفاده نشده؛ `password_hash` با `PASSWORD_DEFAULT`).

## ۲. چیدمان فایل‌ها روی هاست (webroot در برابر کد)

```
~/                     (ریشهٔ هاست؛ خارج از دسترس وب)
├── app/               ← کد PHP، کانفیگ، داده‌های متغیر — هرگز در document root
│   ├── src/           ← هستهٔ backend (فایل‌های PHP این مخزن)
│   ├── config/
│   │   ├── config.php          ← قالب (در مخزن؛ بدون هیچ secret)
│   │   └── config.local.php    ← فقط مالک می‌سازد (chmod 600)؛ DB/کلیدها اینجاست؛ خارج Git/ZIP/لاگ
│   ├── var/
│   │   ├── logs/app.log        ← لاگ خطاهای سرور (غیرعمومی)
│   │   ├── locks/deploy.lock   ← قفل Cron
│   │   └── status.json         ← وضعیت deploy (غیرعمومی؛ auth با توکن داخل فایل)
│   └── uploads/                ← آپلودها؛ خارج از مسیر deploy تا با هر انتشار حفظ شوند
└── public_html/       ← document root فقط شامل:
    ├── index.html              ← خروجی build رابط React (SPA)
    ├── assets/…                ← استاتیک‌های build
    ├── .htaccess               ← rewrite امن (بخش ۴)
    ├── api.php                 ← ورودی API: یک require به ~/app/src/bootstrap.php
    └── index.php               ← fallback امن SPA (در صورت نبود index.html)
```

نکات الزامی:
- هیچ secret، token، رمز یا `config.local.php` در Git، ZIP انتشار، لاگ یا پاسخ وب قرار نمی‌گیرد.
- کل مسیر `~/app` خارج از document root است؛ وب فقط `public_html` را می‌بیند.
- `uploads/` و `config/config.local.php` و `var/` **هنگام deploy دست نمی‌خورند** (بخش ۷).

## ۳. جریان درخواست API

```
مرورگر ──► public_html/.htaccess
              │  /api/*  ──► api.php  (فایل‌های static دست‌نخورده)
              ▼
         app/src/bootstrap.php
              ├── بارگذاری config.local.php (بدون echo/лог‌کردن مقدارها)
              ├── اتصال PDO (charset=utf8mb4, ERRMODE_EXCEPTION)
              └── Router ──► Middleware ──► Handler ──► JSON envelope
```

Middleware به ترتیب (همان ترتیب `src/worker/index.ts`):

1. **هدرهای امنیتی** روی همهٔ پاسخ‌ها: `X-Content-Type-Options: nosniff`،
   `X-Frame-Options: DENY`، `Referrer-Policy`، `Permissions-Policy`، `Strict-Transport-Security`.
2. **`Cache-Control: no-store, no-cache, must-revalidate, private` + `Pragma: no-cache` + `Expires: 0`**
   فقط روی مسیرهای `/api`.
3. **بررسی Origin** برای متدهای ناامن (`POST/PUT/PATCH/DELETE`) زیر `/api/`:
   اگر هدر `Origin` آمده باشد باید با `Host` (یا اولین مقدار `X-Forwarded-Host`) برابر باشد؛
   ناهماهنگی → `403` با پیام «درخواست از منبع نامعتبر رد شد.» (بدون استثنا برای login/setup).
4. **پیشوندهای محافظت‌شده** (همان `PROTECTED_PREFIXES`): نشست باید resolve شود،
   مجوزها **در هر درخواست** از DB خوانده شوند، سپس:
   - `/api/settings` با متد غیر-GET → مجوز `manage_settings`
   - `/api/audit/*` → مجوز `view_audit`
   - سپس `verifyCsrf` (فقط متدهای ناامن).
5. **پاسخ**: `{ok:true,data}` یا `{ok:false,error:{code,message,fields?}}` با همان
   `code`/`status`/متن فارسیِ `src/shared/errors.ts` (`VALIDATION_ERROR=422`،
   `UNAUTHORIZED=401`، `FORBIDDEN=403`، `NOT_FOUND=404`، `CONFLICT=409`،
   `RATE_LIMITED=429`، `INTERNAL=500`)؛ خطای داخلی فقط در `~/app/var/logs/app.log`
   با پاک‌سازی دادهٔ حساس (همان `safeErrorLog`).

روتر: همان خانواده‌های `src/worker/routes/*.ts` با همان متدها و الگوهای `:id`
(health, auth, users, access, customers, rates, settings, quotes, dashboard,
project-progress, audit) + `GET /api/` (بنر نسخه).

## ۴. rewrite امن (public_html/.htaccess)

```apache
RewriteEngine On
RewriteBase /

# API → ورودی PHP (بدون دسترسی به فایل‌های داخلی)
RewriteRule ^api/?$  api.php [L,QSA]
RewriteRule ^api/    api.php [L,QSA]

# فایل‌های واقعی استاتیک همان‌طور سرو شوند
RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]

# SPA fallback
RewriteRule . index.html [L]
```

ملاحظات:
- `api.php` فقط شامل `require dirname(__DIR__) . '/app/src/bootstrap.php';` است؛
  هیچ منطقی در webroot نیست.
- دایرکتوری لیستینگ ممنوع (`Options -Indexes`) و مخفی‌سازی فایل‌های نقطه‌چین.
- در محیط توسعهٔ محلی از `php -S` با یک روتری استفاده می‌شود که همین مسیرها را
  شبیه‌سازی می‌کند (برای تست parity).

## ۵. نشست، CSRF، گذرواژه، مجوزها (بازتولید دقیق رفتار)

- **نشست**: همان مدل `sessions` جدول (id، token_hash، csrf_token، user_agent،
  created/expires/last_seen). کوکی فقط با `HttpOnly; SameSite=Strict; Path=/`
  و `Secure` وقتی HTTPS؛ اتمام نشست با انقضا (`12h` همان TTL فعلی)؛
  خروج = حذف ردیف + پاک‌کردن کوکی.
- **CSRF**: توکن تصادفی per-session؛ در `MeResponse`/`LoginResponse` برمی‌گردد؛
  روی متدهای ناامن با هدر `X-CSRF-Token` (یا همان مکانیزم منبع) تطبیق
  `hash_equals` دارد.
- **گذرواژه**: `password_verify`/`password_hash` با `PASSWORD_DEFAULT`
  (همان الگوریتمی که `src/worker/lib/password.ts` ساخته؛ ستون‌های
  `password_hash/salt/iterations` حفظ می‌شوند — اگر منبع از PBKDF2 استفاده
  می‌کند پیاده‌سازی همان در PHP با `hash_pbkdf2` بازتولید می‌شود؛ جزئیات در
  تست parity).
- **قفل login**: `failed_attempts`/`locked_until` + جدول `login_attempts` با همان
  سقف‌ها و پیام‌های فارسی.
- **مجوزها**: دقیقاً `src/shared/permissions.ts` — ۱۴ کلید، `STAFF_PERMISSIONS`
  (۷ مورد)، `DEFAULT_ADMIN_EXCLUDED=['manage_users']`، حساب اصلی همیشه همه.
  خواندن مجوز در **هر درخواست** از DB (تغییر فوراً اثر کند).

## ۶. پایگاه داده — نگاشت SQLite(D1) → MariaDB 10.11

مجموعه migration **جدید و جدا** در `migrations-mariadb/`؛ فایل‌های `migrations/`
(D1/SQLite) دست‌نخورده می‌مانند و هرگز مستقیم اجرا نمی‌شوند.

| مفهوم SQLite/D1 | MariaDB 10.11 | دلیل |
|---|---|---|
| `TEXT PRIMARY KEY` (id رشته‌ای uuid) | `VARCHAR(64) PRIMARY KEY` | TEXT/BLOB در MariaDB نمی‌تواند PK بدون طول پیشوند باشد؛ uuidها ≤64 |
| `INTEGER` با `CHECK (x IN (0,1))` (بول) | `TINYINT(1)` + `CHECK (x IN (0,1))` | MariaDB CHECK از 10.2 فعال است؛ معنای 0/1 یکسان |
| `TEXT` برای تاریخ ISO-8601 | `VARCHAR(64)` با همان رشتهٔ ISO (UTC) | **تصمیم آگاهانه**: تبدیل به DATETIME خطر تغییر فرمت/ترتیب/منطقه دارد؛ رشته‌های ISO هم‌فرمت به‌صورت لکسیکوگرافیک مرتب‌اند و دقیقاً همان مقادیر منبع را نگه می‌دارند. تولید timestamp فقط در PHP (همان `toISOString()` معادل) |
| `REAL` | `DOUBLE` | همان معنای ممیز شناور؛ پول همین‌طور `INTEGER` (تومان) می‌ماند |
| `INTEGER` (تعداد/درصد) | `INT` / برای درصد `DOUBLE` | مطابق ستون منبع |
| `AUTOINCREMENT` | **وجود ندارد** — همهٔ PKها رشته‌ای‌اند؛ شماره استعلام از جدول `counters` | نگاشت sequence لازم نیست؛ افزایش شمارنده با `UPDATE counters SET value = value + 1` داخل تراکنش + `SELECT` (یا `INSERT … ON DUPLICATE KEY UPDATE`) |
| `INSERT OR IGNORE` | `INSERT IGNORE` | معنای یکسان: خطای کلید تکراری نادیده گرفته شود |
| `ON CONFLICT (key) DO NOTHING` | `ON DUPLICATE KEY UPDATE key = key` (یا `INSERT IGNORE`) | معنای upsert-بی‌اثر |
| `ON CONFLICT … DO UPDATE` | `ON DUPLICATE KEY UPDATE …` | همان |
| ایندکس ناقطه‌ای `WHERE is_primary = 1` | **ستون مجازشدهٔ ذخیره‌شده**: `is_primary_flag TINYINT GENERATED ALWAYS AS (IF(is_primary=1,1,NULL)) STORED` + `UNIQUE(is_primary_flag)` | MariaDB ایندکس ناقطه ندارد؛ NULL در UNIQUE تکراری نیست → «فقط یک حساب اصلی» تضمین می‌شود |
| `strftime('%Y-%m-%dT%H:%M:%fZ','now')` در SQL | تولید timestamp **در PHP** و درج به‌عنوان پارامتر؛ در migrationهای seed: عبارت معادل `DATE_FORMAT` با میلی‌ثانیهٔ ۳ رقمی | فرمت ذخیره باید بایت‌به‌بایت شبیه منبع بماند (`…T12:00:00.123Z`) |
| `PRAGMA foreign_keys = ON` | FK **فعال به‌صورت پیش‌فرض** در InnoDB | نیاز به pragma نیست؛ رفتار `ON DELETE` یکسان |
| `TEXT` برای JSON (`*_json`, `permissions`) | `JSON` یا `MEDIUMTEXT`؟ → **`JSON`** با `JSON_VALID` در اپلیکیشن | MariaDB JSON ذخیره‌سازی بهینه دارد؛ خواندن/نوشتن از PHP با `json_encode/decode` همان رشته را می‌دهد. اگر اختلافی در کلیدها دیده شد، به `MEDIUMTEXT` برمی‌گردیم (پشتیبان) |
| `CHECK` روی ستون‌ها | `CHECK` (فعال در MariaDB ≥10.2) | یکسان؛ در migration جدید بازنویسی می‌شوند |

نکتهٔ حفاظتی: `migrations/` منبع (D1) هرگز تغییر نمی‌کند؛ مجموعهٔ
`migrations-mariadb/` تازه نوشته می‌شود و **فایل SQL فقط توسط مالک** روی
دیتابیس خودش اجرا می‌شود (ما هیچ دسترسی/اجرایی روی DB واقعی نداریم).

## ۷. انتشار با Cron موقت (فلهٔ امن)

سه لایه:

1. **`public_html/deploy/cron.php` یا اسکریپت `~/app/deploy/release.sh`؟**
   تصمیم (به‌روزرسانی مالک — مدل Cron یک‌باره): **دو فایل پایدار، خارج از مسیرهای
   جایگزین‌شونده**:
   - **`deploy_bootstrap.php`** در ریشهٔ دامنه — **ورودی Cron** با فرمان واقعی
     `/usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php` — PHP خالص
     (**بدون Bash، بدون افزونهٔ خاص، بدون توکن**)؛ هدف از `deploy_target.json`
     (`{"sha":"<40hex>"}`) خوانده می‌شود؛ بعد از موفقیت فقط `cronRemovalRequired=true`
     در status ثبت و راهنمای حذف job چاپ می‌کند — **حذف خط Cron فقط دستی توسط مالک از
     پنل DirectAdmin است؛ PHP هرگز فایل‌های crontab را دستکاری نمی‌کند** (بازبینی مالک).
   - `netafraz/deploy/run-release.sh` — ابزار جایگزین/دستی (`PACKAGE=`/`URL=`/`RELEASE=`).
   هر دو **بخشی از release نیستند** (در مخزن‌اند ولی هنگام swap دست نمی‌خورند).
2. **جریان اجرا** (هر دو ابزار — همان قواعد):
   - قفل `flock` روی `~/app/var/locks/deploy.lock` (اجرای همزمان → خروج بی‌صدا با
     کد ۷5؛ نسخهٔ جاری دست‌نخورده).
   - دریافت **بستهٔ build‌شدهٔ یک commit تأییدشده**: ورودی `SHA` (۴۰ کاراکتری) +
     **`RELEASE=owner/repo` (پیشنهادی — GitHub Release عمومی، بدون آپلود دستی؛
     trust anchor = digest ثبت‌شده در API)** یا `PACKAGE=` (فایل آپلودشده) یا
     `URL=` (آدرس عمومی)؛ **SHA الزامی است** — نصب شاخهٔ متحرک بدون SHA ممنوع.
     - بسته از `npm run release:package` ساخته می‌شود (typecheck + Vite build؛
       `dist/client` روی `public_html` می‌نشیند). **منبع خام مخزن هرگز قابل نصب نیست.**
     - **اعتبارسنجی رمزنگارانهٔ اتصال به commit** (هر سه لایه — با تست):
       1. **`.sha256` جداگانه** — سازندهٔ بسته (`build-release.sh`) کنارِ هر tar.gz
          یک فایل فقط-hash می‌سازد؛ `run-release.sh` آن را از **کانال مستقل** می‌گیرد
          (در حالت `URL=` دانلود جداگانهٔ `<url>.sha256`؛ در حالت `PACKAGE=` فایل
          کنارِ بسته) و قبل از هر استخراجی تطبیق می‌دهد. **بدون `.sha256` نصب متوقف
          می‌شود** (`missing_checksum`)؛ ناهماهنگی → `checksum_mismatch` (کد ۶۶).
       2. **نام ریشهٔ archive دقیقاً `hiradbox-<SHA>`** (نه فقط شامل بودن).
       3. **`MANIFEST.sha256` داخل بسته** — hash همهٔ فایل‌ها که build قبل از tar
          می‌سازد؛ پس از استخراج با `sha256sum -c` بررسی می‌شود؛ غایب →
          `missing_manifest`، ناهماهنگ → `manifest_mismatch` (کد ۶۶).
       (پس از آن: وجود فایل‌های امضایی + حداقل اندازه + سلامت tar.)
     - **ردِ placeholder**: نبود نشانگر `HIRADBOX_PLACEHOLDER` در index.html؛
     - **وجود asset واقعی**: ارجاع `assets/*.js` از index.html + حداقل یک فایل
       `public_html/assets/*.js` در بسته.

**بستهٔ انتشار کجا و چگونه ساخته می‌شود (بدن نیاز به Node روی هاست):**

- ساخت بسته فقط در CI انجام می‌شود: job **`packaging`** در `.github/workflows/web-ci.yml`
  بعد از `quality`، روی **همان commitِ merge شده** اجرا می‌شود،
  `npm run release:package $GITHUB_SHA` را می‌زند (typecheck + Vite build + بسته‌بندی)،
  صحت `.sha256` و حضور `MANIFEST` را خودش verify می‌کند و خروجی را به‌عنوان artifact
  **`release-package-<sha>`** (tar.gz + .sha256، ۳۰ روز نگه‌داری) آپلود می‌کند.
- **سپس همان بسته به‌عنوان GitHub Release asset عمومی منتشر می‌شود** (فقط push به `refs/heads/main` — push شاخه‌های کاری و رویدادهای PR هرگز release نمی‌سازند):
  برچسب `release-<sha>`، هدف = خودِ commit، asset = `hiradbox-<sha>.tar.gz` — یک
  **بستهٔ غیرقابل‌تغییر با نام/متادیتای SHA دقیق** که لینک دانلود عمومی و پایدار دارد
  (برخلاف artifact موقت Actions). `GITHUB_TOKEN` همان workflow فقط در env (`GH_TOKEN`)
  و فقط برای این گام می‌آید؛ هرگز در آرگومان/لاگ/مخزن نیست.
- **تمرین انتقال آزمایشی (E2E) در هر push**: همان job پس از انتشار، با `run-release.sh
  SHA=… RELEASE=<owner/repo>` نصب را روی sandbox اجرا می‌کند: انتظار ظهور `digest` در API →
  دانلود → تأیید digest در برابر trust anchor مستقل (API) → نصب بدون Node → بررسی
  محتوا → `--rollback` → بررسی برگشت. یعنی **دریافت/اعتبارسنجی/نصب/rollback با بستهٔ
  واقعیِ همان commit** قبل از هر انتشار واقعیِ مالک تست می‌شود.
- هاست **هرگز Node لازم ندارد** و **آپلود دستی لازم نیست**: Cron همان دستور بالا را با
  `RELEASE=` می‌زند و بسته را مستقیم از Release دانلود می‌کند (روش‌های جایگزین `PACKAGE=`
  و `URL=` برای حالت دستی باقی‌اند).
- **توکن**: مخزن عمومی است؛ دانلود assetهای Release عمومی **بدون توکن** کار می‌کند و
  `GITHUB_TOKEN` فقط برای `gh release create` در CI (env، مجوز `contents: write` در همان
  job) مصرف می‌شود. در هیچ حالتی توکن در URL، فرمان Cron، لاگ، مخزن یا چت قرار نمی‌گیرد.
   - **دانلود قطع‌شده/نیمه‌کاره → حذف staging، خروج با کد غیرصفر، بدون دست زدن
     به نسخهٔ جاری.**
   - **کپی/اسync خطا** → همان رفتار (atomicity با `mv` اتمیک روی همان فایل‌سیستم):
     کل `public_html` جدید + `app/src` جدید در staging آماده می‌شوند، سپس
     `mv public_html public_html.prev && mv staging/public_html public_html`
     (و همین برای `app/src`)؛ خطا در هر مرحله → rollback فوری `mv` معکوس.
   - **حفظ config و uploads**: `config.local.php` و `var/` هرگز در مسیر swap
     نیستند؛ `public_html/uploads` **داخل** swap است اما قبل از جابه‌جایی در
     بستهٔ جدید ادغام و بعد از آن هم در rollback نگه داشته می‌شود (در هر سه
     حالت موفق/شکست/rollback با تست اثبات شده).
   - **وضعیت**: `~/app/var/status.json` (آخرین SHA، زمان، نتیجه، کد خروج) —
     فایل با رمزگذاری/توکن داخلی خوانده می‌شود و از وب قابل دسترسی نیست
     (چون داخل `~/app` است).
   - **لاگ**: `~/app/var/logs/deploy.log` (غیرعمومی).
   - نسخهٔ قبلی در `public_html.prev` + `app/src.prev` نگه داشته می‌شود؛
     **rollback** = جابه‌جایی همان دو با `mv` (دستی یا با فلگ `--rollback`).
3. **روشن/خاموش شدن توسط مالک**: Cron فقط برای یک انتشار تأییدشده تنظیم می‌شود
   (خطِ هر-دقیقه‌ای موقت) و پس از `result=ok` مالک همان job را از پنل DirectAdmin
   دستی حذف می‌کند (دستورالعمل در راهنما) — ابزار هرگز خودش crontab را دستکاری نمی‌کند.
   هیچ Cron دائمی وجود ندارد.

**احراز هویت**: اسکریپت هیچ توکن/رمزی ندارد و لازم ندارد — مخزن عمومی است و assetهای
Release عمومی‌اند؛ `RELEASE=` بدون هیچ token روی هاست کار می‌کند (فقط curl/sha256sum/tar).
روش‌های جایگزین دستی `PACKAGE=`/`URL=` هم بدون توکن‌اند. `GITHUB_TOKEN` فقط در CI و فقط
برای انتشار release مصرف می‌شود؛ **توکن در URL، فایل repo، فرمان Cron، لاگ یا چت قرار
نمی‌گیرد و از مالک خواسته نمی‌شود.**

## ۸. معماری تست parity

```
tests/parity/
├── matrix.ts            ← فهرست همهٔ endpointها (ماتریس رسمی)
├── runner.ts            ← هم‌زمان‌سازی دو سرور + اجرای سناریوها + diff پاسخ‌ها
└── scenarios/*.ts       ← سناریو per-family (setup→login→…→assert)
```

- سمت «مبدأ»: `wrangler dev` با D1 محلی (همان مخزن، بدون تغییر).
- سمت «مقصد»: `php -S 127.0.0.1:8090` با روتر شبیه‌سازی‌شدهٔ بخش ۴ + MariaDB محلی.
- هر سناریو یک زنجیرهٔ درخواست (setup/login/…) است که **به‌صورت موازی روی هر دو
  سرور** اجرا می‌شود و سپس status code + بدنه (به‌جز فیلدهای زمان/nonce) diff می‌شود.
- خروجی: جدول ماتریس endpoint × {مبدأ, مقصد, برابر؟} — دروازهٔ پذیرش.
- تست‌های فرمول (`pricing`, `quote-engine`, `jalali`, `packing`, `permissions`)
  **به‌زبان PHP هم پورت و اجرا می‌شوند** و نتایج با خروجی TypeScript مقایسه می‌شوند
  (برابری نتایج فرمول‌ها).

## ۹. موانع تولید (کار محلی را متوقف نمی‌کنند)

1. نسخهٔ PHP واقعی دامنه (تأیید مالک؛ phpMyAdmin مدرک نیست).
2. زیردامنهٔ staging و پذیرش مالک قبل از جابه‌جایی ترافیک production.
3. عمومی/خصوصی بودن ZIP مخزن برای Cron (روش امن یا fallback — بخش ۷).
4. ایجاد دیتابیس و اجرای SQL فقط توسط مالک طبق راهنما (بدون درخواست رمز از او).
5. Cloudflare تا تأیید نهایی دست‌نخورده می‌ماند؛ هیچ DNS/تنظیم/دیپلوی واقعی
   بدون تأیید مالک انجام نمی‌شود.

## ۱۰. نقشهٔ فایل‌های این مخزن (هدف)

```
migrations-mariadb/        ← SQL اجرایی MariaDB (فقط مالک اجرا می‌کند)
netafraz/
├── ARCHITECTURE.md        ← همین سند (یا نسخهٔ فارسی‌اش در docs/)
├── app/src/               ← backend PHP (bootstrap, http, db, auth, routes, …)
├── app/config/config.example.php
├── public/                ← api.php، .htaccess، روتر dev
├── deploy/                ← deploy_bootstrap.php (ورودی Cron — فرمان DirectAdmin) + run-release.sh (جایگزین) + build-release.sh
└── docs/                  ← راهنمای نصب/انتقال/backup/restore/rollback (فارسی)
tests/parity/              ← ماتریس و runner برابری
```
