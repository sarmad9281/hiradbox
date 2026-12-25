-- migration 0009: جدول سایزهای شیت روکش (ثبت‌شده در نرخ‌ها؛ انتخابی در هر استعلام، بدون پیش‌فرض پنهان)
-- معادل migrations-mariadb/0009. قیمت هر شیت برای هر سایز اختیاری است (NULL یعنی قیمت نرخ روکش).

CREATE TABLE IF NOT EXISTS cover_sheet_sizes (
  id                    TEXT PRIMARY KEY,
  width_mm              INTEGER NOT NULL CHECK (width_mm > 0),
  height_mm             INTEGER NOT NULL CHECK (height_mm > 0),
  price_per_sheet_toman INTEGER CHECK (price_per_sheet_toman IS NULL OR price_per_sheet_toman >= 0),
  active                INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

INSERT OR IGNORE INTO cover_sheet_sizes (id, width_mm, height_mm, price_per_sheet_toman, active, created_at, updated_at) VALUES
  ('cover-size-300x450', 300, 450, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-350x500', 350, 500, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-450x600', 450, 600, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-500x700', 500, 700, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-350x700', 350, 700, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cover-size-300x600', 300, 600, NULL, 1, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z');
