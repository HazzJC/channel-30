ALTER TABLE videos ADD COLUMN discovery_enabled INTEGER NOT NULL DEFAULT 1;
-- Retire the broad launch feed reversibly. Keep its records and community ratings.
UPDATE videos SET discovery_enabled=0 WHERE demo=0 AND source IN ('automatic','setup:public-comedy-playlists','refresh');
UPDATE meta SET value=value+1 WHERE key='catalogue_version';
