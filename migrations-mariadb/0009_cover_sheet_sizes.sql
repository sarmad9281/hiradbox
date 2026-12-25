-- migration-mariadb 0009: جدول سایزهای شیت روکش (ثبت‌شده در نرخ‌ها؛ انتخابی در هر استعلام، بدون پیش‌فرض پنهان)
-- معادل migrations/0009. روی دیتابیس production نت‌افراز یک‌بار در phpMyAdmin اجرا شود؛
-- انتشار Cron/bootstrap مایگریشن اجرا نمی‌کند. قیمت هر شیت برای هر سایز اختیاری است (NULL یعنی قیمت نرخ روکش).
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS cover_sheet_sizes (
  id                    VARCHAR(64) NOT NULL,
  width_mm              INT         NOT NULL CHECK (width_mm > 0),
  height_mm             INT         NOT NULL CHECK (height_mm > 0),
  price_per_sheet_toman INT         NULL CHECK (price_per_sheet_toman IS NULL OR price_per_sheet_toman >= 0),
  active                TINYINT(1)  NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at            VARCHAR(64) NOT NULL,
  updated_at            VARCHAR(64) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_cover_sheet_sizes_active (active, width_mm, height_mm)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT IGNORE INTO cover_sheet_sizes (id, width_mm, height_mm, price_per_sheet_toman, active, created_at, updated_at) VALUES
  ('cover-size-300x450', 300, 450, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-350x500', 350, 500, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-450x600', 450, 600, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-500x700', 500, 700, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-350x700', 350, 700, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-300x600', 300, 600, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z');
