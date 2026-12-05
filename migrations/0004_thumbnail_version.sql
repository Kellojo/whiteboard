-- When a preview was last uploaded. Previews arrive a few seconds after the scene is
-- saved, so caching them by the board's updated_at could pin an outdated image.
ALTER TABLE boards ADD COLUMN thumbnail_at INTEGER;
