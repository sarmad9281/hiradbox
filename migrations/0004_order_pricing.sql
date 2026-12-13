-- migration 0004: نگهداری انتخاب‌های چاپ و UV و نرخ‌های قابل تنظیم قیمت‌گذاری

ALTER TABLE quotes ADD COLUMN four_color_print_enabled INTEGER NOT NULL DEFAULT 0 CHECK (four_color_print_enabled IN (0, 1));
ALTER TABLE quotes ADD COLUMN uv_enabled INTEGER NOT NULL DEFAULT 0 CHECK (uv_enabled IN (0, 1));
ALTER TABLE quotes ADD COLUMN uv_area_width_cm REAL NOT NULL DEFAULT 0 CHECK (uv_area_width_cm >= 0);
ALTER TABLE quotes ADD COLUMN uv_area_height_cm REAL NOT NULL DEFAULT 0 CHECK (uv_area_height_cm >= 0);
ALTER TABLE quotes ADD COLUMN uv_film_cost_toman INTEGER NOT NULL DEFAULT 0 CHECK (uv_film_cost_toman >= 0);

INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES
  ('cover_paper_gsm', '130', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('cover_paper_price_per_gram_toman', '550', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('cellophane_price_per_cm2_toman', '4', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('cover_waste_tiers', '[{"minQuantity":1,"percent":15},{"minQuantity":2000,"percent":8},{"minQuantity":3000,"percent":7},{"minQuantity":4000,"percent":6}]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('four_color_zinc_price_per_plate_toman', '1700000', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('four_color_print_tiers', '[{"minQuantity":1,"ratePerBoxToman":0}]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('uv_price_per_box_toman', '4500', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('uv_minimum_quantity', '1000', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('uv_stencil_cost_toman', '1000000', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL)
ON CONFLICT (key) DO NOTHING;
