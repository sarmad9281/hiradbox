-- migration-mariadb 0001: ساختار اولیه سامانه هیراد باکس — هدف MariaDB 10.11
-- معادل‌سازی با migrations/0001_initial_schema.sql (D1/SQLite) بدون تغییر منبع.
--
-- نگاشت‌های کلیدی (مستندسازی کامل: docs/NETAFRAZ-ARCHITECTURE.md بخش ۶):
--   * TEXT PK رشته‌ای (uuid)        → VARCHAR(64) PRIMARY KEY
--     (MariaDB به TEXT/BLOB بدون طول پیشوند اجازهٔ PK نمی‌دهد)
--   * INTEGER بول با CHECK (0,1)    → TINYINT(1) با همان CHECK
--   * REAL                          → DOUBLE (پول INTEGER/تومان می‌ماند)
--   * TEXT تاریخ ISO-8601 (UTC)     → VARCHAR(64) با همان رشته؛ تولید timestamp فقط در PHP
--     (تصمیم آگاهانه: بدون تبدیل به DATETIME تا فرمت/ترتیب/منطقه دقیقاً حفظ شود)
--   * TEXT برای JSON                → JSON (معادل اعتبارسنجی‌دار LONGTEXT در MariaDB)
--   * PRAGMA foreign_keys           → غیرلازم؛ InnoDB پیش‌فرض FK را فعال دارد
--   * COLLATION                     → utf8mb4_bin در سطح جدول تا مقایسهٔ رشته‌ها
--     بایت‌به‌بایت (مثل BINARY در SQLite) بماند؛ جست‌وجوهای حساس/حساس‌به‌حروف منبع همین‌اند.
--
-- اجرای این فایل فقط توسط مالک و پس از backup انجام می‌شود؛ ما هیچ دسترسی
-- یا اجرایی روی دیتابیس واقعی نداریم.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id              VARCHAR(64)  NOT NULL,
  username        VARCHAR(191) NOT NULL,
  full_name       VARCHAR(191) NOT NULL,
  password_hash   VARCHAR(512) NOT NULL,
  password_salt   VARCHAR(255) NOT NULL,
  password_iterations INT      NOT NULL,
  role            VARCHAR(16)  NOT NULL CHECK (role IN ('admin', 'staff')),
  active          TINYINT(1)   NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  failed_attempts INT          NOT NULL DEFAULT 0,
  locked_until    VARCHAR(64)  NULL,
  last_login_at   VARCHAR(64)  NULL,
  created_at      VARCHAR(64)  NOT NULL,
  updated_at      VARCHAR(64)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_username (username),
  KEY idx_users_role_active (role, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS sessions (
  id           VARCHAR(64)  NOT NULL,
  user_id      VARCHAR(64)  NOT NULL,
  token_hash   VARCHAR(191) NOT NULL,
  csrf_token   VARCHAR(191) NOT NULL,
  user_agent   VARCHAR(512) NULL,
  created_at   VARCHAR(64)  NOT NULL,
  expires_at   VARCHAR(64)  NOT NULL,
  last_seen_at VARCHAR(64)  NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  UNIQUE KEY idx_sessions_token (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS customers (
  id         VARCHAR(64)  NOT NULL,
  name       VARCHAR(191) NOT NULL,
  phone      VARCHAR(64)  NULL,
  address    TEXT         NULL,
  note       TEXT         NULL,
  created_at VARCHAR(64)  NOT NULL,
  updated_at VARCHAR(64)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_customers_name (name),
  KEY idx_customers_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS board_rates (
  id                VARCHAR(64) NOT NULL,
  title             VARCHAR(191) NOT NULL,
  thickness_mm      DOUBLE      NOT NULL CHECK (thickness_mm IN (1.5, 2)),
  sheet_width_mm    INT         NOT NULL CHECK (sheet_width_mm > 0),
  sheet_length_mm   INT         NOT NULL CHECK (sheet_length_mm > 0),
  price_per_kg_toman INT        NOT NULL CHECK (price_per_kg_toman >= 0),
  sheet_weight_kg   DOUBLE      NOT NULL CHECK (sheet_weight_kg > 0),
  effective_from    VARCHAR(64) NOT NULL,
  active            TINYINT(1)  NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  note              TEXT        NULL,
  created_at        VARCHAR(64) NOT NULL,
  updated_at        VARCHAR(64) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_board_rates_active (active, effective_from),
  KEY idx_board_rates_thickness (thickness_mm)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS cover_rates (
  id                    VARCHAR(64) NOT NULL,
  title                 VARCHAR(191) NOT NULL,
  kind                  VARCHAR(16) NOT NULL CHECK (kind IN ('glossy', 'fantasy', 'printed', 'custom')),
  sheet_width_mm        INT         NOT NULL CHECK (sheet_width_mm > 0),
  sheet_length_mm       INT         NOT NULL CHECK (sheet_length_mm > 0),
  price_per_sheet_toman INT         NOT NULL CHECK (price_per_sheet_toman >= 0),
  effective_from        VARCHAR(64) NOT NULL,
  active                TINYINT(1)  NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  note                  TEXT        NULL,
  created_at            VARCHAR(64) NOT NULL,
  updated_at            VARCHAR(64) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_cover_rates_active (active, effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS app_settings (
  `key`      VARCHAR(191) NOT NULL,
  value      TEXT         NOT NULL,
  updated_at VARCHAR(64)  NOT NULL,
  updated_by VARCHAR(64)  NULL,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS quotes (
  id                     VARCHAR(64) NOT NULL,
  number                 VARCHAR(64) NOT NULL,
  status                 VARCHAR(16) NOT NULL CHECK (status IN ('draft', 'final', 'cancelled')),
  customer_id            VARCHAR(64) NOT NULL,
  created_by             VARCHAR(64) NOT NULL,
  finalized_by           VARCHAR(64) NULL,
  width_mm               DOUBLE      NOT NULL,
  length_mm              DOUBLE      NOT NULL,
  base_height_mm         DOUBLE      NOT NULL,
  lid_height_mm          DOUBLE      NOT NULL,
  quantity               INT         NOT NULL,
  board_rate_id          VARCHAR(64) NOT NULL,
  cover_rate_id          VARCHAR(64) NOT NULL,
  waste_percent          DOUBLE      NOT NULL DEFAULT 0,
  extra_cover_sheets     INT         NOT NULL DEFAULT 0,
  services_cost_toman    INT         NOT NULL DEFAULT 0,
  print_cost_toman       INT         NOT NULL DEFAULT 0,
  accessories_cost_toman INT         NOT NULL DEFAULT 0,
  other_cost_toman       INT         NOT NULL DEFAULT 0,
  discount_toman         INT         NOT NULL DEFAULT 0,
  profit_percent         DOUBLE      NOT NULL DEFAULT 0,
  tax_enabled            TINYINT(1)  NOT NULL DEFAULT 0 CHECK (tax_enabled IN (0, 1)),
  tax_percent            DOUBLE      NOT NULL DEFAULT 0,
  manual_costs_confirmed TINYINT(1)  NOT NULL DEFAULT 0 CHECK (manual_costs_confirmed IN (0, 1)),
  internal_note          TEXT        NULL,
  customer_note          TEXT        NULL,
  final_total_toman      INT         NULL,
  revision_of            VARCHAR(64) NULL,
  created_at             VARCHAR(64) NOT NULL,
  updated_at             VARCHAR(64) NOT NULL,
  finalized_at           VARCHAR(64) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_quotes_number (number),
  CONSTRAINT fk_quotes_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_quotes_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_quotes_finalized_by FOREIGN KEY (finalized_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_quotes_board_rate FOREIGN KEY (board_rate_id) REFERENCES board_rates (id) ON DELETE RESTRICT,
  CONSTRAINT fk_quotes_cover_rate FOREIGN KEY (cover_rate_id) REFERENCES cover_rates (id) ON DELETE RESTRICT,
  CONSTRAINT fk_quotes_revision_of FOREIGN KEY (revision_of) REFERENCES quotes (id) ON DELETE SET NULL,
  KEY idx_quotes_status (status, created_at),
  KEY idx_quotes_customer (customer_id),
  KEY idx_quotes_created (created_at),
  KEY idx_quotes_number (number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS quote_snapshots (
  id              VARCHAR(64) NOT NULL,
  quote_id        VARCHAR(64) NOT NULL,
  formulas_json   JSON        NOT NULL,
  board_rate_json JSON        NOT NULL,
  cover_rate_json JSON        NOT NULL,
  settings_json   JSON        NOT NULL,
  result_json     JSON        NOT NULL,
  created_at      VARCHAR(64) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_quote_snapshots_quote (quote_id),
  CONSTRAINT fk_snapshots_quote FOREIGN KEY (quote_id) REFERENCES quotes (id) ON DELETE CASCADE,
  KEY idx_quote_snapshots_quote (quote_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS audit_logs (
  id           VARCHAR(64)  NOT NULL,
  actor_id     VARCHAR(64)  NULL,
  actor_name   VARCHAR(191) NULL,
  action       VARCHAR(191) NOT NULL,
  entity_type  VARCHAR(191) NOT NULL,
  entity_id    VARCHAR(64)  NULL,
  details_json JSON         NULL,
  ip           VARCHAR(64)  NULL,
  created_at   VARCHAR(64)  NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL,
  KEY idx_audit_logs_created (created_at),
  KEY idx_audit_logs_action (action),
  KEY idx_audit_logs_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS login_attempts (
  id         VARCHAR(64) NOT NULL,
  username   VARCHAR(191) NOT NULL,
  ip         VARCHAR(64) NULL,
  success    TINYINT(1)  NOT NULL CHECK (success IN (0, 1)),
  created_at VARCHAR(64) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_login_attempts_username (username, created_at),
  KEY idx_login_attempts_ip (ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- سکانس شماره استعلام (بجای AUTOINCREMENT؛ همهٔ PKها رشته‌ای‌اند)
CREATE TABLE IF NOT EXISTS counters (
  name  VARCHAR(64) NOT NULL,
  value INT NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
