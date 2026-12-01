-- +goose Up
ALTER TABLE plugin_v2_instances
  ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE plugin_v2_instances
  DROP COLUMN IF EXISTS display_name;
