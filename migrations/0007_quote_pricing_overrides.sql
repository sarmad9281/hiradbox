-- migration 0007: مقادیر قیمت‌گذاریِ قابل ویرایشِ هر استعلام (pricingOverrides)
-- تنظیمات سراسری پیش‌فرض اولیه‌اند؛ مقادیر این استعلام در همین ستون JSON ذخیره می‌شوند
-- و هنگام نهایی‌سازی در snapshot (settings/constants مؤثر) تثبیت می‌شوند.
ALTER TABLE quotes ADD COLUMN pricing_overrides_json TEXT;
