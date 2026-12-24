-- migration-mariadb 0007: مقادیر قیمت‌گذاریِ قابل ویرایشِ هر استعلام (pricingOverrides)
-- معادل migrations/0007. روی دیتابیس production نت‌افراز یک‌بار در phpMyAdmin اجرا شود؛
-- انتشار Cron/bootstrap مایگریشن اجرا نمی‌کند.
SET NAMES utf8mb4;

ALTER TABLE quotes ADD COLUMN pricing_overrides_json JSON NULL;
