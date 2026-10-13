-- Keep each clip's rating totals on the clip, so loading the catalogue no longer
-- scans every rating, and index exactly what the catalogue query asks for, so it
-- reads only servable clips. Both cut D1 rows read by roughly two thirds.
ALTER TABLE videos ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN rating_sum INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN rating_sessions INTEGER NOT NULL DEFAULT 0;
UPDATE videos SET
  rating_count = (SELECT COUNT(*) FROM ratings r WHERE r.video_id = videos.id),
  rating_sum = COALESCE((SELECT SUM(score) FROM ratings r WHERE r.video_id = videos.id), 0),
  rating_sessions = (SELECT COUNT(DISTINCT session_id) FROM ratings r WHERE r.video_id = videos.id)
WHERE id IN (SELECT DISTINCT video_id FROM ratings);
CREATE INDEX videos_pool ON videos(active, discovery_enabled, validated_at);
-- Ratings get their own version, so a new rating patches scores into the cached
-- catalogue (reading only rated clips) instead of forcing a full reload.
INSERT OR IGNORE INTO meta VALUES('ratings_version', 0);
CREATE INDEX videos_rated ON videos(rating_count) WHERE rating_count > 0;
