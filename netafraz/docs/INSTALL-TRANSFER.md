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
~/app/
├── deploy/run-release.sh     ← اسکریپت انتشار (یک‌بار نصب؛ بخشی از release نیست)
├── app/
│   ├── src/                  ← کد PHP (جایگزین‌شدنی هنگام انتشار)
│   ├── config/
│   │   ├── config.example.php  ← نمونه (در مخزن)
│   │   └── config.local.php    ← تنظیمات واقعی شما (هرگز جایگزین/حذف نمی‌شود)
│   └── var/                  ← لاگ، status، قفل (غیرعمومی)
├── uploads/                  ← فایل‌های آپلودی (دست‌نخورده)
└── public_html/              ← ریشهٔ وب (جایگزین‌شدنی)
    ├── api.php               ← فرانت‌کنترل API
    ├── .htaccess             ← rewrite قواعد وب
    ├── index.html
    └── assets/               ← خروجی build فرانت‌اند
```

### ۱.۲. آپلود فایل‌ها

1. آخرین نسخهٔ تأییدشده را از GitHub دانلود کنید (ZIP یا clone از طریق Terminal).
2. محتوای `netafraz/app/src` را در `~/app/app/src` و `netafraz/public_html` را در `~/app/public_html` بگذارید.
3. `netafraz/deploy/run-release.sh` را در `~/app/deploy/` کپی و اجراپذیر کنید:
   ```bash
   mkdir -p ~/app/deploy
   cp run-release.sh ~/app/deploy/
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
   ```
   phpMyAdmin: انتخاب دیتابیس → تب Import → انتخاب فایل → Go (به‌ترتیب، چهار بار).
   ⚠️ اجرای SQL فقط روی دیتابیس **خودتان**؛ این فایل‌ها را هرگز به دیتابیس دیگری وصل نکنید.
4. پس از اجرا، جدول‌های `users`, `sessions`, `customers`, `board_rates`, `cover_rates`, `app_settings`, `quotes`, `quote_snapshots`, `audit_logs`, `login_attempts`, `counters` باید موجود باشند.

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
chmod 750 ~/app/app/var ~/app/uploads
chmod 640 ~/app/app/config/config.local.php
# محافظت: هیچ‌چیز حساسی نباید در public_html باشد
ls ~/app/public_html/   # فقط api.php، .htaccess، index.html، assets/
```

### ۱.۶. راه‌اندازی اولیهٔ حساب

1. دامنه را باز کنید: `https://your-domain.com/api/health` باید `{"ok":true,...}` برگرداند.
2. نخستین بار که باز می‌کنید، صفحهٔ **راه‌اندازی اولیه** ظاهر می‌شود: نام، نام کاربری و رمز مدیر اصلی را وارد کنید.
3. پس از ساخت، همیشه از صفحهٔ ورود استفاده کنید؛ مسیر راه‌اندازی قفل می‌شود.

### ۱.۷. (اختیاری) Cron برای به‌روزرسانی

فقط در زمان انتشار — نه دائمی — یک خط مثل زیر در DirectAdmin → Cron اضافه کنید و **بعد از اجرا حذفش کنید**:

```
*/5 * * * * ~/app/deploy/run-release.sh REPO=sarmad9281/hiradbox SHA=<۴۰ کاراکتر hex تأییدشده> TAG=vX.Y >/dev/null 2>&1
```

- `SHA` **الزامی** است؛ بدون SHA اجرا نمی‌شود (نصب شاخهٔ متحرک `main` ممنوع).
- اگر مخزن خصوصی است، دانلود با توکن نیاز دارد: توکن را **فقط** از متغیر محیطی/secret manager هاست بدهید؛ توکن در URL، فرمان Cron، لاگ یا چت ممنوع است. اگر چنین راه امنی ندارید، از راه جایگزین: ZIP دستی آپلودشده توسط خودتان (بند ۲.۳).
- پس از انتشار موفق: فایل Cron را حذف/غیرفعال کنید. **Cron دائمی هر-دقیقه‌ای نداشته باشید.**

---

## ۲. انتشار نسخهٔ جدید

### ۲.۱. با `run-release.sh` (روش معمول)

```bash
~/app/deploy/run-release.sh REPO=sarmad9281/hiradbox SHA=<sha تأییدشده> TAG=v2.1.0
```

- خروجی `0` = موفق؛ `75` = اجرای همزمان در جریان است (بی‌خطر، دوباره امتحان کنید).
- هر کد غیرصفر = **نسخهٔ جاری دست‌نخورده** مانده؛ دلیل در `~/app/var/logs/deploy.log` و نتیجه در `~/app/var/status.json`.
- اعتبارسنجی‌ها: سلامت فایل فشرده، تطابق SHA، حضور `app/src/bootstrap.php` و `public_html/api.php` و `.htaccess`، حجم منطقی.
- **حفظ می‌شوند**: `config.local.php`، `uploads/`، `var/` (لاگ‌ها و status).
- **نگه داشته می‌شود**: نسخهٔ قبلی در `app/src.prev` و `public_html.prev`.

### ۲.۲. بازگردانی (rollback)

```bash
~/app/deploy/run-release.sh --rollback
```

دو پوشهٔ فعلی و `.prev` جابه‌جا می‌شوند؛ status در `var/status.json` با `rollback_ok` ثبت می‌شود.
در صورت نیاز، بعد از rollback دوباره `--rollback` بزنید تا به نسخهٔ منتشرشده برگردید.

### ۲.۳. انتشار دستی (بدون Cron — جایگزین امن برای مخزن خصوصی)

1. ZIP یک commit تأییدشده را خودتان دانلود/دریافت کنید.
2. محتوای `netafraz/app/src` و `netafraz/public_html` را جایگزین کنید (موقتاً نسخهٔ قبلی را به `.prev` ببرید).
3. `config.local.php` و `uploads/` دست‌نخورده بمانند؛ بعد سلامت را با `/api/health` بسنجید.

---

## ۳. پشتیبان‌گیری و بازگردانی داده

### ۳.۱. پشتیبان (هفته‌ای + قبل از هر انتشار)

از DirectAdmin → **Backup** (یا phpMyAdmin → Export):
- کل دیتابیس را به‌صورت SQL با `utf8mb4` خروجی بگیرید و دانلود کنید.
- پوشهٔ `~/app/uploads/` را هم جداگانه فشرده کنید.

نمونه با Terminal (اگر mysqldump در دسترس باشد):
```bash
mysqldump --default-character-set=utf8mb4 -u hiradbox_user -p hiradbox | gzip > ~/backup/hiradbox-$(date +%F).sql.gz
tar czf ~/backup/uploads-$(date +%F).tar.gz -C ~/app uploads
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
- [ ] `sessionSecret` تصادفی و متفاوت از نمونه.
- [ ] `public_html` فقط فایل‌های عمومی؛ `app/` و `var/` از وب قابل دسترسی نیستند.
- [ ] HTTPS فعال (Let's Encrypt از DirectAdmin).
- [ ] Cron انتشار **فقط** برای مدت انتشار، و بعد حذف.
- [ ] پشتیبان هفتگی دیتابیس + uploads در جایی خارج از هاست (در صورت امکان).
- [ ] به‌روزرسانی‌های امنیتی PHP/MariaDB از مسیر هاست‌دهنده.
