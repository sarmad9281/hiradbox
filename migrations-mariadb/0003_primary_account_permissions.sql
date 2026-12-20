-- migration-mariadb 0003: حساب اصلی و کنترل دسترسی مدیران
-- (معادل migrations/0003_primary_account_permissions.sql — رفتار و پیام‌ها یکسان)
--
-- نگاشت‌ها:
--   * ایندکس ناقطه‌ای SQLite:
--       CREATE UNIQUE INDEX ... ON users (is_primary) WHERE is_primary = 1;
--     MariaDB ایندکس ناقطه ندارد → ستون مجازشدهٔ ذخیره‌شده:
--       is_primary_flag = IF(is_primary=1, 1, NULL) با UNIQUE
--     (NULL در ایندکس یکتا تکراری حساب نمی‌شود؛ پس دقیقاً «حداکثر یک حساب اصلی»)
--   * زیرپرسول هم‌جدولی در UPDATE (خطای 1093 در MySQL/MariaDB) → جدول مشتق‌شده.
--   * strftime(...'now') → عبارت معادل UTC با میلی‌ثانیهٔ ۳ رقمی (بخش 0002).

SET NAMES utf8mb4;

-- ۱) ستون‌های ساده
ALTER TABLE users
  ADD COLUMN is_primary INT NOT NULL DEFAULT 0,
  ADD COLUMN permissions JSON NOT NULL DEFAULT ('[]'),
  ADD COLUMN primary_set_at VARCHAR(64) NULL;

-- ۲) ستون مجازشدهٔ ایندکس یکتای «فقط یک حساب اصلی» + خود ایندکس
ALTER TABLE users
  ADD COLUMN is_primary_flag TINYINT GENERATED ALWAYS AS (IF(is_primary = 1, 1, NULL)) STORED;

CREATE UNIQUE INDEX idx_users_single_primary ON users (is_primary_flag);

-- ب) قدیمی‌ترین مدیر فعال (اگر هنوز حساب اصلی‌ای ثبت نشده)
UPDATE users
   SET is_primary = 1,
       primary_set_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
 WHERE id = (
        SELECT id FROM (
          SELECT id FROM users
           WHERE role = 'admin' AND active = 1
           ORDER BY created_at ASC, id ASC
           LIMIT 1
        ) AS oldest_active_admin
      )
   AND NOT EXISTS (SELECT 1 FROM users WHERE is_primary = 1);

-- ج) اگر مدیر فعالی نبود، قدیمی‌ترین مدیر موجود
UPDATE users
   SET is_primary = 1,
       primary_set_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
 WHERE id = (
        SELECT id FROM (
          SELECT id FROM users
           WHERE role = 'admin'
           ORDER BY created_at ASC, id ASC
           LIMIT 1
        ) AS oldest_admin
      )
   AND NOT EXISTS (SELECT 1 FROM users WHERE is_primary = 1);

-- حساب اصلی همیشه همهٔ مجوزها را دارد (لیست با ترتیب رسمی فهرست مجوزها)
UPDATE users
   SET permissions = '["manage_users","view_customers","manage_customers","view_rates","manage_rates","view_quotes","create_quotes","edit_drafts","finalize_quotes","cancel_quotes","print_customer_quote","view_workshop_analysis","view_audit","manage_settings"]'
 WHERE is_primary = 1;

-- ایندکس صفحهٔ «کنترل دسترسی» و گزارش فعالیت‌ها (DESC در MariaDB پشتیبانی می‌شود)
CREATE INDEX idx_audit_logs_action_created ON audit_logs (action, created_at DESC);
