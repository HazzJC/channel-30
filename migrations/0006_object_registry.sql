-- Every Durable Object the app creates, so the daily job can find stale ones and
-- have them delete their own storage (Cloudflare can't list or wipe them for us),
-- and so room creation can be capped per day to stay inside the free tier.
CREATE TABLE objects (
  ns TEXT NOT NULL,          -- 'room' or 'limiter'
  do_id TEXT NOT NULL,       -- Durable Object ID (hex)
  room TEXT,                 -- room code, for rooms
  created_at INTEGER NOT NULL,
  PRIMARY KEY (ns, do_id)
);
CREATE INDEX objects_created ON objects(ns, created_at);
