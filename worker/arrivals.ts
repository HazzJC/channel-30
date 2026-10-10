// New arrivals: the newest clips the collector found, rated by anyone who watches
// them and kept or removed by the owner.
import { decode, invalidate, publishRating } from "./catalogue";
import { HttpError, type Env } from "./env";

export const PAGE = 30;
const STALE = 30 * 86400000;

export async function arrivals(env: Env, guestId: string, offset: number) {
  const rows = await env.DB.prepare(
    `SELECT * FROM videos WHERE active=1 AND discovery_enabled=1 AND validated_at>=? AND (language='unknown' OR language='none' OR language LIKE 'en%') ORDER BY added_at DESC, rowid DESC LIMIT ? OFFSET ?`,
  )
    .bind(Date.now() - STALE, PAGE + 1, offset)
    .all<Record<string, any>>();
  const list = rows.results.slice(0, PAGE);
  if (!list.length) return { videos: [], more: false };
  const ids = list.map((r) => r.id as string),
    marks = ids.map(() => "?").join(",");
  const [stats, mine] = await Promise.all([
    env.DB.prepare(
      `SELECT video_id, COUNT(*) count, AVG(score) average, SUM(score) sum, COUNT(DISTINCT session_id) sessions FROM ratings WHERE video_id IN (${marks}) GROUP BY video_id`,
    )
      .bind(...ids)
      .all<Record<string, any>>(),
    env.DB.prepare(
      `SELECT video_id, score FROM ratings WHERE guest_id=? AND video_id IN (${marks})`,
    )
      .bind(guestId, ...ids)
      .all<{ video_id: string; score: number }>(),
  ]);
  const stat = new Map(stats.results.map((s) => [s.video_id, s])),
    own = new Map(mine.results.map((m) => [m.video_id, m.score]));
  return {
    videos: list.map((r) => ({
      ...decode({ ...r, ...stat.get(r.id) }),
      addedAt: r.added_at || r.validated_at,
      kept: !!r.kept_at,
      mine: own.get(r.id),
    })),
    more: rows.results.length > PAGE,
  };
}

// A rating from watching on your own. Ratings from the same day share a session,
// so solo viewing can't inflate the "rated across sessions" requirement.
export async function rateAlone(
  env: Env,
  guestId: string,
  videoId: unknown,
  score: unknown,
) {
  if (typeof videoId !== "string" || !/^[\w-]{11}$/.test(videoId))
    throw new HttpError("Invalid video ID.");
  if (
    !Number.isInteger(score) ||
    (score as number) < 1 ||
    (score as number) > 5
  )
    throw new HttpError("Rate from 1 to 5.");
  const exists = await env.DB.prepare(
    "SELECT 1 FROM videos WHERE id=? AND active=1",
  )
    .bind(videoId)
    .first();
  if (!exists) throw new HttpError("That clip is no longer available.", 404);
  const at = Date.now();
  await publishRating(env, {
    id: crypto.randomUUID(),
    guestId,
    videoId,
    score: score as number,
    sessionId: `solo:${new Date(at).toISOString().slice(0, 10)}`,
    at,
  });
}

export async function keep(env: Env, videoId: unknown, kept: boolean) {
  if (typeof videoId !== "string" || !/^[\w-]{11}$/.test(videoId))
    throw new HttpError("Invalid video ID.");
  await env.DB.prepare("UPDATE videos SET kept_at=? WHERE id=?")
    .bind(kept ? Date.now() : 0, videoId)
    .run();
  invalidate();
}
