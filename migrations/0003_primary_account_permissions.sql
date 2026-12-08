-- migration 0003: حساب اصلی و کنترل دسترسی مدیران
--
-- ۱) نشانه «حساب اصلی» روی جدول کاربران اضافه می‌شود (نه نقش جدید؛ CHECK نقش دست‌نخورده می‌ماند).
-- ۲) مجوزهای واگذارشده به هر مدیر در ستون permissions (JSON) نگه داشته می‌شود.
-- ۳) حساب اصلی همیشه همه مجوزها را دارد و مجوزهایش از او گرفته نمی‌شود.
--
-- نکته برای دیتابیس‌های موجود: ستون‌ها NOT NULL با DEFAULT اضافه می‌شوند، پس روی جدولی که
-- از قبل کاربر دارد هم بدون خطا اعمال می‌شود.
--
-- تعیین حساب اصلی در همین migration انجام می‌شد:
--   الف) اگر جدول کاربران خالی است، کاری لازم نیست؛ صفحه راه‌اندازی اولین حساب را
--        با is_primary = 1 می‌سازد.
--   ب) اگر کاربر وجود دارد و حساب اصلی نیست، قدیمی‌ترین مدیر فعال حساب اصلی می‌شود.
--   ج) اگر مدیر فعال وجود ندارد، قدیمی‌ترین مدیر موجود حساب اصلی می‌شود.
--   د) اگر هیچ مدیری وجود ندارد، حساب اصلی تعیین نمی‌شود و مسیر «تعیین حساب اصلی»
--        (Claim) به‌عنوان fallback فقط یک بار و با تأیید رمز در دسترس است.

ALTER TABLE users ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]';
ALTER TABLE users ADD COLUMN primary_set_at TEXT;

-- حداکثر یک حساب اصلی در کل سامانه
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_primary
  ON users (is_primary)
  WHERE is_primary = 1;

-- ب) قدیمی‌ترین مدیر فعال
UPDATE users
   SET is_primary = 1,
       primary_set_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = (
        SELECT id FROM users
         WHERE role = 'admin' AND active = 1
         ORDER BY created_at ASC, id ASC
         LIMIT 1
       )
   AND NOT EXISTS (SELECT 1 FROM users WHERE is_primary = 1);

-- ج) اگر مدیر فعالی نبود، قدیمی‌ترین مدیر موجود
UPDATE users
   SET is_primary = 1,
       primary_set_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = (
        SELECT id FROM users
         WHERE role = 'admin'
         ORDER BY created_at ASC, id ASC
         LIMIT 1
       )
   AND NOT EXISTS (SELECT 1 FROM users WHERE is_primary = 1);

-- حساب اصلی همیشه همه مجوزها را دارد (لیست با ترتیب رسمی فهرست مجوزها)
UPDATE users
   SET permissions = '["manage_users","view_customers","manage_customers","view_rates","manage_rates","view_quotes","create_quotes","edit_drafts","finalize_quotes","cancel_quotes","print_customer_quote","view_workshop_analysis","view_audit","manage_settings"]'
 WHERE is_primary = 1;

-- ایندکس صفحه «کنترل دسترسی» و گزارش فعالیت‌ها
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
  ON audit_logs (action, created_at DESC);
