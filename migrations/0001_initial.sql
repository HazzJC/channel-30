CREATE TABLE videos (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, creator TEXT NOT NULL, thumbnail TEXT NOT NULL,
 duration REAL NOT NULL CHECK(duration >= 1 AND duration <= 30), bucket INTEGER NOT NULL,
 language TEXT NOT NULL DEFAULT 'unknown', source TEXT NOT NULL, validated_at INTEGER NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX videos_eligible ON videos(active,bucket,duration);
CREATE INDEX videos_refresh ON videos(validated_at);
CREATE TABLE blocked_videos(id TEXT PRIMARY KEY, reason TEXT, at INTEGER NOT NULL);
CREATE TABLE ratings(guest_id TEXT NOT NULL, video_id TEXT NOT NULL REFERENCES videos(id), score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5), session_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(guest_id,video_id));
CREATE INDEX ratings_video ON ratings(video_id);
CREATE TABLE rating_events(id TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE imports(id TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE reports(id TEXT PRIMARY KEY, video_id TEXT NOT NULL, guest_id TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0);
CREATE INDEX reports_open ON reports(resolved,at);
CREATE TABLE collector_state(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE room_results(id TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE meta(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT INTO meta VALUES('catalogue_version',0);
