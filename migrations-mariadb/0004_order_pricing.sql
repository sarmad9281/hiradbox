-- migration-mariadb 0004: نگهداری انتخاب‌های چاپ و UV و نرخ‌های قابل تنظیم قیمت‌گذاری
-- (معادل migrations/0004_order_pricing.sql)
--
-- نگاشت‌ها: INTEGER بول+CHECK → TINYINT(1)+CHECK؛ REAL → DOUBLE؛
-- ON CONFLICT DO NOTHING → INSERT IGNORE؛ عبارت زمانی مثل 0002.

SET NAMES utf8mb4;

ALTER TABLE quotes
  ADD COLUMN four_color_print_enabled TINYINT(1) NOT NULL DEFAULT 0 CHECK (four_color_print_enabled IN (0, 1)),
  ADD COLUMN uv_enabled TINYINT(1) NOT NULL DEFAULT 0 CHECK (uv_enabled IN (0, 1)),
  ADD COLUMN uv_area_width_cm DOUBLE NOT NULL DEFAULT 0 CHECK (uv_area_width_cm >= 0),
  ADD COLUMN uv_area_height_cm DOUBLE NOT NULL DEFAULT 0 CHECK (uv_area_height_cm >= 0),
  ADD COLUMN uv_film_cost_toman INT NOT NULL DEFAULT 0 CHECK (uv_film_cost_toman >= 0);

INSERT IGNORE INTO app_settings (`key`, value, updated_at, updated_by) VALUES
  ('cover_paper_gsm', '130', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('cover_paper_price_per_gram_toman', '550', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('cellophane_price_per_cm2_toman', '4', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('cover_waste_tiers', '[{"minQuantity":1,"percent":15},{"minQuantity":2000,"percent":8},{"minQuantity":3000,"percent":7},{"minQuantity":4000,"percent":6}]', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('four_color_zinc_price_per_plate_toman', '1700000', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('four_color_print_tiers', '[{"minQuantity":1,"ratePerBoxToman":0}]', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('uv_price_per_box_toman', '4500', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('uv_minimum_quantity', '1000', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL),
  ('uv_stencil_cost_toman', '1000000', CONCAT(LEFT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.%f'), 23), 'Z'), NULL);
