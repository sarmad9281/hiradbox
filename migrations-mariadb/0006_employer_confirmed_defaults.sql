-- migration-mariadb 0006: قواعد تأییدشدهٔ کارفرما (۲۰۲۶-۱۲-۲۴) — معادل migrations/0006
-- ۱) ثابت‌های فرمول برای همهٔ جعبه‌های دوتکه ثابت‌اند: BOARD_TRIM=15، LID_CLEARANCE=5، COVER_TURN_IN=31.
--    مقادیر قبلی (برای نمونه 200/150) در دیتابیس موجود به این مقادیر اصلاح می‌شوند.
-- ۲) پیش‌فرض‌های placeholder چاپ/زینک با مقادیر تأییدشدهٔ نمونهٔ شیت ۳۵×۵۰ جایگزین می‌شوند،
--    فقط وقتی مقدار فعلی هنوز همان placeholder اولیه باشد (مقدار واردشدهٔ مدیر دست نخورده می‌ماند).
--    نرخ چاپ و زینک به سایز شیت وابسته‌اند؛ مدیر برای سایزهای دیگر از تنظیمات تغییر می‌دهد.
-- روی دیتابیس production نت‌افراز باید این فایل یک‌بار در phpMyAdmin اجرا شود؛
-- انتشار Cron/bootstrap مایگریشن اجرا نمی‌کند.

SET NAMES utf8mb4;

UPDATE app_settings
SET value = '15', updated_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
WHERE `key` = 'board_trim_mm';

UPDATE app_settings
SET value = '5', updated_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
WHERE `key` = 'lid_clearance_mm';

UPDATE app_settings
SET value = '31', updated_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
WHERE `key` = 'cover_turn_in_mm';

UPDATE app_settings
SET value = '1000000', updated_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
WHERE `key` = 'four_color_zinc_price_per_plate_toman' AND value = '1700000';

UPDATE app_settings
SET value = '[{"minQuantity":1,"ratePerBoxToman":4500}]', updated_at = CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z')
WHERE `key` = 'four_color_print_tiers' AND value = '[{"minQuantity":1,"ratePerBoxToman":0}]';
