-- migration 0003: حساب اصلی و کنترل دسترسی مدیران
--
-- ۱) نشانه «حساب اصلی» روی جدول کاربران اضافه می‌شود (نه نقش جدید؛ CHECK نقش دست‌نخورده می‌ماند).
-- ۲) مجوزهای قابل واگذاری به هر مدیر در ستون permissions (JSON) نگه داشته می‌شود.
-- ۳) حساب اصلی همیشه همه مجوزها را دارد و این مجوزها از او گرفته نمی‌شوند.
--
-- نکته مهم برای دیتابیس‌های موجود: ستون‌ها NOT NULL با DEFAULT اضافه می‌شوند، پس
-- روی جدولی که از قبل کاربر دارد هم بدون خطا اعمال می‌شود.
-- حساب اصلی در این migration ساخته نمی‌شود؛ اگر دیتابیس کاربر دارد، مدیر باید از
-- صفحه «کنترل دسترسی» یک حساب را به حساب اصلی ارتقا دهد.

ALTER TABLE users ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]';
ALTER TABLE users ADD COLUMN primary_set_at TEXT;

-- حداکثر یک حساب اصلی در کل سامانه
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_primary
  ON users (is_primary)
  WHERE is_primary = 1;

-- جدول فعالیت‌ها از قبل وجود دارد؛ این ایندکس برای صفحه «کنترل دسترسی» و audit است
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
  ON audit_logs (action, created_at DESC);
