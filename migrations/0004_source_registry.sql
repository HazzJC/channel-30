-- Source registry: discovery sources are data, scored and promoted automatically,
-- instead of a hardcoded allowlist. Statuses: probation | active | retired.
CREATE TABLE sources(
 id TEXT PRIMARY KEY, origin TEXT NOT NULL, status TEXT NOT NULL, label TEXT,
 added_at INTEGER NOT NULL, pages INTEGER NOT NULL DEFAULT 0,
 inspected INTEGER NOT NULL DEFAULT 0, eligible INTEGER NOT NULL DEFAULT 0,
 accepted INTEGER NOT NULL DEFAULT 0, last_visit INTEGER NOT NULL DEFAULT 0,
 exhausted_at INTEGER NOT NULL DEFAULT 0, status_reason TEXT
);
CREATE INDEX sources_status ON sources(status);
-- Popularity and channel are free in the same videos.list call; added_at powers "newest"
-- and weekly growth. retired_reason marks reversible automatic or admin retirement.
ALTER TABLE videos ADD COLUMN channel_id TEXT;
ALTER TABLE videos ADD COLUMN views INTEGER;
ALTER TABLE videos ADD COLUMN likes INTEGER;
ALTER TABLE videos ADD COLUMN added_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN retired_reason TEXT;
CREATE INDEX videos_channel ON videos(channel_id);
-- The four community playlists and four approved creators stay trusted seeds.
INSERT OR IGNORE INTO sources(id,origin,status,label,added_at) VALUES
 ('PLv3TTBr1W_9tppikBxAE_G6qjWdBljBHJ','seed','active','Instant Regret — EpicDonutDude',strftime('%s','now')*1000),
 ('PLYb74g1gGQ0wmPN8vemhi49o6yu9TNOGm','seed','active','Instant Regret (Memes)',strftime('%s','now')*1000),
 ('PLfINogWdDN60ooq4cglyFNzya34TkJaJQ','seed','active','Ancient Memes and internet classics',strftime('%s','now')*1000),
 ('PLHEBsC_NxJ_R3KnXJa4BfF7NEbnNvW_jg','seed','active','ancient memes',strftime('%s','now')*1000),
 ('UUjWsE9cjRu5gImk99yFhwVg','seed','active','Gianni Matragrano',strftime('%s','now')*1000),
 ('UU4mvIQntW-fX27Ez-U-KDHw','seed','active','Luke Correia',strftime('%s','now')*1000),
 ('UU6MFZAOHXlKK1FI7V0XQVeA','seed','active','ProZD',strftime('%s','now')*1000),
 ('UUPdaxSov0mgwh77JvjQO2jQ','seed','active','Man Carrying Thing',strftime('%s','now')*1000);
-- Related playlists the previous collector already found keep feeding as seeds.
INSERT OR IGNORE INTO sources(id,origin,status,added_at)
 SELECT DISTINCT substr(source,19),'seed','active',strftime('%s','now')*1000 FROM videos
 WHERE source LIKE 'playlist:haiku-v1:PL%' AND discovery_enabled=1;
