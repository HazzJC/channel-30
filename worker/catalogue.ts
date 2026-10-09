import {
  fromYouTube,
  eligible,
  rank,
  type LengthRule,
  type Video,
  type RatingEvent,
} from "../shared/model";
import { HttpError, type Env } from "./env";
const cache = new Map<string, { at: number; version: number; ids: string[] }>();
const records = new Map<string, Video>();
let recordVersion = -1;
export function invalidate() {
  cache.clear();
  records.clear();
  recordVersion = -1;
}
export function decode(r: any): Video {
  return {
    id: r.id,
    title: r.title,
    creator: r.creator,
    thumbnail: r.thumbnail,
    duration: r.duration,
    bucket: r.bucket,
    language: r.language,
    source: r.source,
    validatedAt: r.validated_at,
    demo: !!r.demo,
    count: r.count || 0,
    average: r.average || 0,
    score: rank(r.sum || 0, r.count || 0),
    sessions: r.sessions || 0,
  };
}
export async function pool(
  env: Env,
  rule: LengthRule = { kind: "max", min: 1, max: 30 },
  language = "english",
) {
  const key = JSON.stringify([rule, language]);
  const ver =
    (await env.DB.prepare(
      "SELECT value FROM meta WHERE key='catalogue_version'",
    ).first<number>("value")) || 0;
  if (recordVersion !== ver) {
    invalidate();
    recordVersion = ver;
  }
  for (const [entry, value] of cache)
    if (Date.now() - value.at >= 30000) cache.delete(entry);
  const old = cache.get(key);
  if (old && old.version === ver && Date.now() - old.at < 30000)
    return old.ids.map((id) => records.get(id)!);
  const clause =
    rule.kind === "exact" ? "v.bucket = ?" : "v.duration BETWEEN ? AND ?";
  const args = rule.kind === "exact" ? [rule.max] : [rule.min, rule.max];
  const rows = await env.DB.prepare(
    `SELECT v.*, COALESCE(r.count,0) count, r.average, r.sum, r.sessions FROM videos v LEFT JOIN (SELECT video_id, COUNT(*) count, AVG(score) average, SUM(score) sum, COUNT(DISTINCT session_id) sessions FROM ratings GROUP BY video_id) r ON r.video_id=v.id WHERE v.active=1 AND v.discovery_enabled=1 AND v.validated_at>=? AND ${clause} AND (?='any' OR v.language='unknown' OR v.language='none' OR v.language LIKE 'en%') ORDER BY v.id`,
  )
    .bind(Date.now() - 30 * 86400000, ...args, language)
    .all();
  const videos = rows.results.map((row) => {
    const video = decode(row);
    records.set(video.id, video);
    return video;
  });
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(key, {
    at: Date.now(),
    version: ver,
    ids: videos.map((v) => v.id),
  });
  return videos;
}
export async function upsert(env: Env, v: Video) {
  const exists = await env.DB.prepare(
    "SELECT id FROM blocked_videos WHERE id=?",
  )
    .bind(v.id)
    .first();
  if (exists) return false;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO videos(id,title,creator,thumbnail,duration,bucket,language,source,validated_at,active,demo,channel_id,views,likes,added_at) SELECT ?,?,?,?,?,?,?,?,?,1,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM blocked_videos WHERE id=?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,creator=excluded.creator,thumbnail=excluded.thumbnail,duration=excluded.duration,bucket=excluded.bucket,language=excluded.language,source=excluded.source,validated_at=excluded.validated_at,active=1,discovery_enabled=CASE WHEN videos.retired_reason IS NOT NULL THEN videos.discovery_enabled ELSE 1 END,channel_id=COALESCE(excluded.channel_id,videos.channel_id),views=COALESCE(excluded.views,videos.views),likes=COALESCE(excluded.likes,videos.likes) WHERE NOT EXISTS(SELECT 1 FROM blocked_videos WHERE id=excluded.id)`,
    ).bind(
      v.id,
      v.title,
      v.creator,
      v.thumbnail,
      v.duration,
      v.bucket,
      v.language,
      v.source,
      v.validatedAt,
      v.demo ? 1 : 0,
      v.channelId ?? null,
      v.views ?? null,
      v.likes ?? null,
      Date.now(),
      v.id,
    ),
    env.DB.prepare(
      "UPDATE meta SET value=value+1 WHERE key='catalogue_version'",
    ),
  ]);
  invalidate();
  return true;
}
export async function submit(env: Env, id: string) {
  const cached = await env.DB.prepare(
    "SELECT * FROM videos WHERE id=? AND active=1 AND discovery_enabled=1 AND validated_at>?",
  )
    .bind(id, Date.now() - 86400000)
    .first();
  if (cached) return { video: decode(cached), existing: true };
  if (
    await env.DB.prepare("SELECT id FROM blocked_videos WHERE id=?")
      .bind(id)
      .first()
  )
    throw new HttpError("This video was removed from the catalogue.");
  if (!env.YOUTUBE_API_KEY)
    throw new HttpError(
      "Live submissions need a YouTube API key. The local demo uses simulated clips.",
      503,
    );
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search = new URLSearchParams({
    id,
    key: env.YOUTUBE_API_KEY,
    part: "snippet,contentDetails,status,liveStreamingDetails,statistics",
    fields:
      "items(id,snippet(title,channelId,channelTitle,defaultAudioLanguage,defaultLanguage,liveBroadcastContent),contentDetails(duration,contentRating),status(privacyStatus,embeddable,madeForKids),liveStreamingDetails,statistics(viewCount,likeCount))",
  }).toString();
  const r = await fetch(url);
  if (!r.ok)
    throw new HttpError(
      "YouTube validation is temporarily unavailable. Try later.",
      503,
    );
  const data = (await r.json()) as { items: any[] };
  const video = fromYouTube(data.items?.[0], "guest");
  if (!video)
    throw new HttpError(
      "Use a public, embeddable, unrestricted complete video lasting 1–30 seconds.",
    );
  await upsert(env, video);
  return { video, existing: false };
}
export async function publishRating(env: Env, e: RatingEvent) {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO ratings(guest_id,video_id,score,session_id,at) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM rating_events WHERE id=?) AND EXISTS(SELECT 1 FROM videos WHERE id=?) ON CONFLICT(guest_id,video_id) DO UPDATE SET score=excluded.score,session_id=excluded.session_id,at=excluded.at WHERE excluded.at>=ratings.at`,
    ).bind(e.guestId, e.videoId, e.score, e.sessionId, e.at, e.id, e.videoId),
    env.DB.prepare(
      "INSERT OR IGNORE INTO rating_events(id,at) VALUES(?,?)",
    ).bind(e.id, e.at),
    env.DB.prepare(
      "UPDATE meta SET value=value+1 WHERE key='catalogue_version'",
    ),
  ]);
  invalidate();
}
export async function seedDemo(env: Env) {
  if (env.DEV_DEMO !== "true") return;
  if (await env.DB.prepare("SELECT id FROM videos LIMIT 1").first()) return;
  const titles = [
    "The dramatic entrance",
    "A very confident pigeon",
    "Mission: snack time",
    "The chair had other plans",
    "An unexpected plot twist",
    "One tiny inconvenience",
    "The slowest getaway",
    "Absolutely nailed it",
    "A suspiciously good idea",
    "The world’s smallest drama",
  ];
  const statements = Array.from({ length: 180 }, (_, i) => {
    const duration = (i % 30) + 1;
    return env.DB.prepare(
      "INSERT OR IGNORE INTO videos(id,title,creator,thumbnail,duration,bucket,language,source,validated_at,active,demo) VALUES(?,?,?,?,?,?,?,?,?,1,1)",
    ).bind(
      `demo${String(i).padStart(7, "0")}`,
      titles[i % 10],
      `Demo studio ${(i % 12) + 1}`,
      "",
      duration,
      duration,
      "en",
      "local-simulation",
      Date.now(),
    );
  });
  for (let i = 0; i < statements.length; i += 25)
    await env.DB.batch(statements.slice(i, i + 25));
  invalidate();
}
export { eligible };
