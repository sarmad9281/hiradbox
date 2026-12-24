-- MariaDB equivalent of migrations/0005_independent_board_rates_and_waste.sql
SET NAMES utf8mb4;
ALTER TABLE quotes ADD COLUMN lid_board_rate_id VARCHAR(64) NULL;
UPDATE quotes SET lid_board_rate_id = board_rate_id WHERE lid_board_rate_id IS NULL;
ALTER TABLE quotes
  ADD CONSTRAINT fk_quotes_lid_board_rate FOREIGN KEY (lid_board_rate_id) REFERENCES board_rates (id) ON DELETE RESTRICT;
INSERT IGNORE INTO app_settings (`key`, value, updated_at, updated_by)
SELECT 'board_waste_tiers', value, updated_at, updated_by
FROM app_settings WHERE `key` = 'cover_waste_tiers';
