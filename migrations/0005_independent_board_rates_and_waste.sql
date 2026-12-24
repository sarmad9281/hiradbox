-- Add independent lid board selection and independent board waste tiers.
-- Existing quotes retain their chosen board by copying the legacy id.
ALTER TABLE quotes ADD COLUMN lid_board_rate_id TEXT REFERENCES board_rates (id) ON DELETE RESTRICT;
UPDATE quotes SET lid_board_rate_id = board_rate_id WHERE lid_board_rate_id IS NULL;

-- Preserve current cover waste policy as the initial board waste policy.
INSERT INTO app_settings (key, value, updated_at, updated_by)
SELECT 'board_waste_tiers', value, updated_at, updated_by
FROM app_settings WHERE key = 'cover_waste_tiers'
ON CONFLICT (key) DO NOTHING;
