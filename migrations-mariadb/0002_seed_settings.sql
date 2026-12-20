-- migration-mariadb 0002: مقادیر پیش‌فرض تنظیمات پایه (معادل migrations/0002_seed_settings.sql)
-- توجه: هیچ نرخ مقوا یا روکش و هیچ قیمت/وزنی درج نمی‌شود؛ مدیر نرخ‌های واقعی را
-- از رابط کاربری وارد می‌کند.
--
-- نگاشت‌ها:
--   * strftime('%Y-%m-%dT%H:%M:%fZ','now')  →  CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3),
--     '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
--     (فرمت دقیقاً مثل منبع: میلی‌ثانیهٔ ۳ رقمی و پسوند Z — تولید timestamp در PHP
--      در اپلیکیشن اصلی است؛ این عبارت فقط برای مقادیر seed است.)
--   * ON CONFLICT (key) DO NOTHING          → INSERT IGNORE (کلید تکراری نادیده گرفته می‌شود)

SET NAMES utf8mb4;

INSERT IGNORE INTO app_settings (`key`, value, updated_at, updated_by) VALUES
  ('board_trim_mm', '15', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('lid_clearance_mm', '5', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('cover_turn_in_mm', '31', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('default_profit_percent', '0', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('default_tax_percent', '0', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('quote_validity_days', '7', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('company_name', 'هیراد باکس', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('company_phone', '', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('company_address', '', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('company_national_id', '', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('company_note', '', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL);

INSERT IGNORE INTO counters (name, value) VALUES ('quote_number', 0);
