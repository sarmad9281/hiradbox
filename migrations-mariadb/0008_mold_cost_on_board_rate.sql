-- migration-mariadb 0008: هزینه ساخت قالب ثبت‌شده روی نرخ مقوا (برای مدل همین نرخ)
-- معادل migrations/0008. روی دیتابیس production نت‌افراز یک‌بار در phpMyAdmin اجرا شود؛
-- انتشار Cron/bootstrap مایگریشن اجرا نمی‌کند.
SET NAMES utf8mb4;

ALTER TABLE board_rates ADD COLUMN mold_cost_toman INT NOT NULL DEFAULT 0 CHECK (mold_cost_toman >= 0);
