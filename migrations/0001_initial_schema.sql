-- migration 0001: ساختار اولیه سامانه هیراد باکس
-- تمام تاریخ‌ها به صورت UTC و با فرمت ISO-8601 ذخیره می‌شوند (مثلاً 2026-01-01T12:00:00.000Z)
-- مبالغ به تومان و به صورت عدد صحیح ذخیره می‌شوند.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  full_name     TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  last_login_at TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);
CREATE INDEX IF NOT EXISTS idx_users_role_active ON users (role, active);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL,
  csrf_token  TEXT NOT NULL,
  user_agent  TEXT,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS customers (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT,
  address    TEXT,
  note       TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (name);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone);

CREATE TABLE IF NOT EXISTS board_rates (
  id                TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  thickness_mm      REAL NOT NULL CHECK (thickness_mm IN (1.5, 2)),
  sheet_width_mm    INTEGER NOT NULL CHECK (sheet_width_mm > 0),
  sheet_length_mm   INTEGER NOT NULL CHECK (sheet_length_mm > 0),
  price_per_kg_toman INTEGER NOT NULL CHECK (price_per_kg_toman >= 0),
  sheet_weight_kg   REAL NOT NULL CHECK (sheet_weight_kg > 0),
  effective_from    TEXT NOT NULL,
  active            INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  note              TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_board_rates_active ON board_rates (active, effective_from);
CREATE INDEX IF NOT EXISTS idx_board_rates_thickness ON board_rates (thickness_mm);

CREATE TABLE IF NOT EXISTS cover_rates (
  id                    TEXT PRIMARY KEY,
  title                 TEXT NOT NULL,
  kind                  TEXT NOT NULL CHECK (kind IN ('glossy', 'fantasy', 'printed', 'custom')),
  sheet_width_mm        INTEGER NOT NULL CHECK (sheet_width_mm > 0),
  sheet_length_mm       INTEGER NOT NULL CHECK (sheet_length_mm > 0),
  price_per_sheet_toman INTEGER NOT NULL CHECK (price_per_sheet_toman >= 0),
  effective_from        TEXT NOT NULL,
  active                INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  note                  TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cover_rates_active ON cover_rates (active, effective_from);

CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT
);

CREATE TABLE IF NOT EXISTS quotes (
  id                    TEXT PRIMARY KEY,
  number                TEXT NOT NULL UNIQUE,
  status                TEXT NOT NULL CHECK (status IN ('draft', 'final', 'cancelled')),
  customer_id           TEXT NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  created_by            TEXT NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  finalized_by          TEXT REFERENCES users (id) ON DELETE SET NULL,

  -- ورودی‌های سفارش
  width_mm              REAL NOT NULL,
  length_mm             REAL NOT NULL,
  base_height_mm        REAL NOT NULL,
  lid_height_mm         REAL NOT NULL,
  quantity              INTEGER NOT NULL,
  board_rate_id         TEXT NOT NULL REFERENCES board_rates (id) ON DELETE RESTRICT,
  cover_rate_id         TEXT NOT NULL REFERENCES cover_rates (id) ON DELETE RESTRICT,
  waste_percent         REAL NOT NULL DEFAULT 0,
  extra_cover_sheets    INTEGER NOT NULL DEFAULT 0,
  services_cost_toman   INTEGER NOT NULL DEFAULT 0,
  print_cost_toman      INTEGER NOT NULL DEFAULT 0,
  accessories_cost_toman INTEGER NOT NULL DEFAULT 0,
  other_cost_toman      INTEGER NOT NULL DEFAULT 0,
  discount_toman        INTEGER NOT NULL DEFAULT 0,
  profit_percent        REAL NOT NULL DEFAULT 0,
  tax_enabled           INTEGER NOT NULL DEFAULT 0 CHECK (tax_enabled IN (0, 1)),
  tax_percent           REAL NOT NULL DEFAULT 0,
  manual_costs_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (manual_costs_confirmed IN (0, 1)),
  internal_note         TEXT,
  customer_note         TEXT,

  -- نتیجه محاسبه (تومان)
  final_total_toman     INTEGER,

  -- revision tracking
  revision_of           TEXT REFERENCES quotes (id) ON DELETE SET NULL,

  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  finalized_at          TEXT
);

CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes (status, created_at);
CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes (customer_id);
CREATE INDEX IF NOT EXISTS idx_quotes_created ON quotes (created_at);
CREATE INDEX IF NOT EXISTS idx_quotes_number ON quotes (number);

-- snapshot کامل نرخ‌ها، ثابت‌های فرمول و نتیجه محاسبه در لحظه نهایی‌سازی
CREATE TABLE IF NOT EXISTS quote_snapshots (
  id             TEXT PRIMARY KEY,
  quote_id       TEXT NOT NULL UNIQUE REFERENCES quotes (id) ON DELETE CASCADE,
  formulas_json  TEXT NOT NULL,
  board_rate_json TEXT NOT NULL,
  cover_rate_json TEXT NOT NULL,
  settings_json  TEXT NOT NULL,
  result_json    TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quote_snapshots_quote ON quote_snapshots (quote_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
  actor_name  TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  details_json TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  id          TEXT PRIMARY KEY,
  username    TEXT NOT NULL,
  ip          TEXT,
  success     INTEGER NOT NULL CHECK (success IN (0, 1)),
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_username ON login_attempts (username, created_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts (ip, created_at);

-- سکانس شماره استعلام
CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
