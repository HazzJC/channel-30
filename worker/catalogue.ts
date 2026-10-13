import {
  fromYouTube,
  eligible,
  rank,
  type LengthRule,
  type Video,
  type RatingEvent,
} from "../shared/model";
import { HttpError, type Env } from "./env";
// The whole servable catalogue as one snapshot, shared through Cloudflare's edge
// cache and kept in memory per isolate. Length and language rules are applied in
// memory, so one D1 read serves every rule. Imports, removals and restores bump
// catalogue_version for an immediate full refresh; ratings bump ratings_version,
// which patches scores in without re-reading the catalogue.
const SNAPSHOT_TTL = 15 * 60000,
  IMPORT_GRACE = 60000;
// Workers' shared cache (the DOM typings in this project don't know about it).
const edgeCache = () => (caches as unknown as { default: Cache }).default;
type Snapshot = {
  version: number;
  ratings: number;
  at: number;
  videos: Video[];
};
let snapshot: Snapshot | undefined;
export function invalidate() {
  snapshot = undefined;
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
    ...ratingFields(
      r.count ?? r.rating_count ?? 0,
      r.sum ?? r.rating_sum ?? 0,
      r.sessions ?? r.rating_sessions ?? 0,
    ),
  };
}
function ratingFields(count: number, sum: number, sessions: number) {
  return {
    count,
    average: count ? sum / count : 0,
    score: rank(sum, count),
    sessions,
  };
}
async function catalogue(env: Env): Promise<Video[]> {
  const now = Date.now();
  const meta = await env.DB.prepare(
    "SELECT key, value FROM meta WHERE key IN ('catalogue_version','ratings_version')",
  ).all<{ key: string; value: number }>();
  const read = (k: string) => meta.results.find((m) => m.key === k)?.value || 0;
  const version = read("catalogue_version"),
    ratings = read("ratings_version");
  // During a collector run every import batch bumps the version; a snapshot under a
  // minute old keeps serving through the burst, so new clips appear within a minute.
  const usable = (s?: Snapshot) =>
    !!s &&
    now - s.at < SNAPSHOT_TTL &&
    (s.version === version || now - s.at < IMPORT_GRACE);
  const key = `https://catalogue.internal/v${version}`;
  if (!usable(snapshot)) {
    snapshot = undefined;
    try {
      const hit = await edgeCache().match(key);
      if (hit) {
        const shared = (await hit.json()) as Snapshot;
        if (usable(shared)) snapshot = shared;
      }
    } catch {
      /* no edge cache here (local tests): read D1 */
    }
  }
  let changed = false;
  if (!snapshot) {
    const rows = await env.DB.prepare(
      "SELECT * FROM videos WHERE active=1 AND discovery_enabled=1 AND validated_at>=? ORDER BY id",
    )
      .bind(now - 30 * 86400000)
      .all();
    snapshot = { version, ratings, at: now, videos: rows.results.map(decode) };
    changed = true;
  } else if (snapshot.ratings !== ratings) {
    // Only ratings moved: patch scores from the (small) set of rated clips.
    const rated = await env.DB.prepare(
      "SELECT id, rating_count, rating_sum, rating_sessions FROM videos WHERE rating_count > 0",
    ).all<{
      id: string;
      rating_count: number;
      rating_sum: number;
      rating_sessions: number;
    }>();
    const by = new Map(rated.results.map((r) => [r.id, r]));
    snapshot = {
      ...snapshot,
      ratings,
      videos: snapshot.videos.map((v) => {
        const r = by.get(v.id);
        return {
          ...v,
          ...ratingFields(
            r?.rating_count || 0,
            r?.rating_sum || 0,
            r?.rating_sessions || 0,
          ),
        };
      }),
    };
    changed = true;
  }
  if (changed)
    try {
      await edgeCache().put(
        key,
        new Response(JSON.stringify(snapshot), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `max-age=${SNAPSHOT_TTL / 1000}`,
          },
        }),
      );
    } catch {
      /* fine: this isolate still has it in memory */
    }
  return snapshot.videos;
}
export function bumpRatings(env: Env) {
  return env.DB.prepare(
    "UPDATE meta SET value=value+1 WHERE key='ratings_version'",
  );
}
// Recomputes stored rating totals for the given clips from their ratings.
export function refreshRatings(env: Env, ids: string[]) {
  return ids.map((id) =>
    env.DB.prepare(
      "UPDATE videos SET rating_count=(SELECT COUNT(*) FROM ratings WHERE video_id=?1), rating_sum=COALESCE((SELECT SUM(score) FROM ratings WHERE video_id=?1),0), rating_sessions=(SELECT COUNT(DISTINCT session_id) FROM ratings WHERE video_id=?1) WHERE id=?1",
    ).bind(id),
  );
}
export async function pool(
  env: Env,
  rule: LengthRule = { kind: "max", min: 1, max: 30 },
  language = "english",
) {
  return (await catalogue(env)).filter(
    (v) =>
      eligible(v, rule) &&
      (language === "any" || /^(unknown|none|en)/i.test(v.language)),
  );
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
    // Totals live on the clip; bumping ratings_version lets caches patch scores
    // in without reloading the whole catalogue.
    ...refreshRatings(env, [e.videoId]),
    bumpRatings(env),
  ]);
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
