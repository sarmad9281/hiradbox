-- migration 0002: مقادیر پیش‌فرض تنظیمات پایه
-- توجه: هیچ نرخ مقوا یا روکش و هیچ قیمت/وزنی در این migration درج نمی‌شود.
-- مدیر باید نرخ‌های واقعی را از رابط کاربری وارد کند.

INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES
  ('board_trim_mm', '15', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('lid_clearance_mm', '5', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('cover_turn_in_mm', '31', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('default_profit_percent', '0', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('default_tax_percent', '0', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('quote_validity_days', '7', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('company_name', 'هیراد باکس', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('company_phone', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('company_address', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('company_national_id', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL),
  ('company_note', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL)
ON CONFLICT (key) DO NOTHING;

INSERT INTO counters (name, value) VALUES ('quote_number', 0)
ON CONFLICT (name) DO NOTHING;
