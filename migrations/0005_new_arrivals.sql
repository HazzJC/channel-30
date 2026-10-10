-- New arrivals: the owner can mark a fresh clip as kept, and the feed reads the
-- newest clips through an index instead of scanning the catalogue.
ALTER TABLE videos ADD COLUMN kept_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX videos_added ON videos(added_at);
