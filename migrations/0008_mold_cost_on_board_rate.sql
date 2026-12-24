-- migration 0008: هزینه ساخت قالب ثبت‌شده روی نرخ مقوا (برای مدل همین نرخ)
-- معادل migrations-mariadb/0008. روی دیتابیس production نت‌افراز یک‌بار در phpMyAdmin اجرا شود؛
-- انتشار Cron/bootstrap مایگریشن اجرا نمی‌کند.
ALTER TABLE board_rates ADD COLUMN mold_cost_toman INTEGER NOT NULL DEFAULT 0;
