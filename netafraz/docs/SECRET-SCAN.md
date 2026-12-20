# گزارش secret-scan مخزن عمومی hiradbox

**تاریخ اجرا:** ۲۰۲۶-۱۲-۲۰ (بازبینی دورهٔ ۳، بند ۴)
**دامنه:** کل فایل‌های tracked درخت کاری + **تمام تاریخچهٔ Git** (هر commit، هر rev، هر blob اضافه‌شده)
**روش:** الگویی‌محور با grep روی `git log -p --all`، `git ls-tree` همهٔ revها، و `git grep` روی درخت جاری؛ دستی روی فایل‌های حساس (`*.env*`, `.dev.vars*`, `*.pem`, `id_*`, `credentials`, `*.key`).

## نتیجه: ✅ هیچ credential واقعی پیدا نشد

| بررسی | نتیجه |
|---|---|
| افزودنِ هرگزِ فایل حساس (`.env`/`.dev.vars`/`*.pem`/`id_rsa`/`credentials`/`*.key`) در کل تاریخچه | **هیچ** |
| الگوهای کلید واقعی در کل تاریخچه: AWS `AKIA…`، GitHub `ghp_/gho_/github_pat_`، Slack `xox…`، SendGrid `SG.`، Google `AIza…`، کلیدهای `sk-…`، `-----BEGIN … PRIVATE KEY-----` | **هیچ match** |
| JWT ساختاری (`eyJ….….…`) در درخت و تاریخچه | **۰** |
| `Bearer <مقدار بلند ثابت>` در کد | **هیچ** |
| `.dev.vars` (رویداد secret واقعیِ محیط محلی) | gitignored (`.gitignore:5`) و **هرگز commit نشده** |

## مقادیر نمونه/dummy (نیاز به اقدام ندارند)

| محل | مقدار | طبقه‌بندی |
|---|---|---|
| `.dev.vars.example:5` (tracked، عمداً نمونه) | `SESSION_SECRET=replace-with-a-long-random-string-at-least-32-chars` | **dummy آشکار** — متن دستورالحم، نه راز |
| `tests/helpers/harness.ts:7` | `SESSION_SECRET = 'test-session-secret-with-enough-entropy-123456'` | **dummy تست** — ثابت قطعیِ فقط برای تست‌ها |
| `.github/workflows/web-ci.yml` | `${{ github.token }}` | **عبارت CI** — مقدار نیست؛ فقط env در همان job مصرف می‌شود |
| `tests/fixtures/*` و mock server | digest/override آزمایشی | fixture تست، بدون ارزش امنیتی |

## نکات

- اعتبارنامهٔ احراز GitHub برای این محیط کاری **خارج از مخزن** است و هرگز به مخزن/تاریخچه اضافه نشده؛ در گزارش/لاگ/URL قرار نمی‌گیرد.
- اگر در آینده secret واقعی به اشتباه commit شد: **فوراً گزارش به مالک + چرخاندن (rotate) آن secret در سرویس مبدأ**، سپس حذف امن از تاریخچه (filter-repo) — مقدار هرگز در چت/گزارش بازتولید نمی‌شود.
- اجرای مجدد این اسکن پیش از هر انتشار عمومیِ بعدی توصیه می‌شود.
