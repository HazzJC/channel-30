// Source registry, gap-targeted work plans and automatic curation.
import {
  BUCKETS,
  DEFAULT_QUALITY,
  RULES,
  calibrate,
  deficits,
  plan,
  queryFor,
  review,
  uploadsFor,
  type Quality,
  type SourceRow,
} from "../shared/collection";
import { DISCOVERY_SOURCE, validSourceId } from "../shared/discovery";
import { invalidate, pool } from "./catalogue";
import { HttpError, type Env } from "./env";

const bump = (env: Env) =>
  env.DB.prepare("UPDATE meta SET value=value+1 WHERE key='catalogue_version'");

export function coverageTarget(env: Env) {
  return Math.max(1, Number(env.COVERAGE_TARGET) || 80);
}
// Coverage counts the default English/unknown pool, which is what most games deal from.
export async function coverage(env: Env) {
  const videos = await pool(env, { kind: "max", min: 1, max: 30 }, "english");
  const counts = Array(BUCKETS).fill(0);
  for (const v of videos) counts[v.bucket - 1]++;
  return counts as number[];
}

export async function quality(env: Env): Promise<Quality> {
  const stored = await env.DB.prepare(
    "SELECT value FROM collector_state WHERE key='quality'",
  ).first<string>("value");
  return stored
    ? { ...DEFAULT_QUALITY, ...JSON.parse(stored) }
    : DEFAULT_QUALITY;
}

export async function sourceRow(env: Env, id: string) {
  return env.DB.prepare("SELECT * FROM sources WHERE id=?")
    .bind(id)
    .first<SourceRow>();
}

async function probationCount(env: Env) {
  return (
    (await env.DB.prepare(
      "SELECT COUNT(*) n FROM sources WHERE status='probation'",
    ).first<number>("n")) || 0
  );
}
// New playlists or creators join on probation, within the trial cap.
export async function addSources(
  env: Env,
  found: { id: string; label?: string }[],
  origin: "search" | "creator",
) {
  let room = RULES.probationCap - (await probationCount(env));
  let added = 0;
  for (const f of found) {
    if (room <= 0) break;
    if (!validSourceId(f.id)) continue;
    const result = await env.DB.prepare(
      "INSERT OR IGNORE INTO sources(id,origin,status,label,added_at) VALUES(?,?,'probation',?,?)",
    )
      .bind(
        f.id,
        origin,
        String(f.label || "").slice(0, 120) || null,
        Date.now(),
      )
      .run();
    if (result.meta.changes) {
      room--;
      added++;
    }
  }
  return added;
}

// Channels already vouched for by curated playlists become creator sources.
async function mineCreators(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT channel_id, MAX(creator) name, COUNT(*) n FROM videos WHERE active=1 AND discovery_enabled=1 AND channel_id IS NOT NULL GROUP BY channel_id HAVING n>=2 AND 'UU'||substr(channel_id,3) NOT IN (SELECT id FROM sources) ORDER BY n DESC LIMIT 3",
  ).all<{ channel_id: string; name: string }>();
  const found = rows.results.flatMap((r) => {
    const id = uploadsFor(r.channel_id);
    return id ? [{ id, label: r.name }] : [];
  });
  return found.length ? addSources(env, found, "creator") : 0;
}

export async function workPlan(env: Env, maxPages: number) {
  await mineCreators(env);
  const target = coverageTarget(env),
    gaps = deficits(await coverage(env), target);
  const [sources, hist, rotation] = await Promise.all([
    env.DB.prepare(
      "SELECT * FROM sources WHERE status!='retired'",
    ).all<SourceRow>(),
    env.DB.prepare(
      `SELECT substr(source,${DISCOVERY_SOURCE.length + 1}) id, bucket, COUNT(*) n FROM videos WHERE active=1 AND discovery_enabled=1 AND source LIKE '${DISCOVERY_SOURCE}%' GROUP BY source, bucket`,
    ).all<{ id: string; bucket: number; n: number }>(),
    env.DB.prepare(
      "SELECT value FROM collector_state WHERE key='search_rotation'",
    ).first<string>("value"),
  ]);
  const hists = new Map<string, number[]>();
  for (const r of hist.results) {
    const h = hists.get(r.id) || Array(BUCKETS).fill(0);
    h[r.bucket - 1] = r.n;
    hists.set(r.id, h);
  }
  const turn = Number(rotation) || 0,
    query = queryFor(gaps, turn);
  if (query)
    await env.DB.prepare(
      "INSERT OR REPLACE INTO collector_state VALUES('search_rotation',?)",
    )
      .bind(String(turn + 1))
      .run();
  return {
    target,
    deficits: gaps,
    missing: gaps.reduce((a, b) => a + b, 0),
    visits: plan(
      sources.results,
      hists,
      gaps,
      target,
      Math.min(25, Math.max(1, maxPages)),
    ),
    query,
  };
}

// Per-page progress from the collector: update counters, then promote or retire.
export async function recordProgress(env: Env, data: any) {
  if (Array.isArray(data.discovered)) {
    const added = await addSources(
      env,
      data.discovered
        .slice(0, 20)
        .map((d: any) => ({ id: String(d.id), label: d.title })),
      "search",
    );
    return { added };
  }
  const id = String(data.source || "");
  if (!validSourceId(id)) throw new HttpError("Unknown source.");
  const s = await sourceRow(env, id);
  if (!s) throw new HttpError("Unknown source.");
  if (data.unavailable) {
    await retire(env, id, "unavailable");
    return { status: "retired" };
  }
  const n = (v: unknown) => Math.max(0, Math.min(500, Number(v) || 0));
  const next: SourceRow = {
    ...s,
    pages: s.pages + 1,
    inspected: s.inspected + n(data.inspected),
    eligible: s.eligible + n(data.eligible),
    accepted: s.accepted + n(data.accepted),
    last_visit: Date.now(),
    exhausted_at: data.exhausted ? Date.now() : 0,
  };
  await env.DB.prepare(
    "UPDATE sources SET pages=?,inspected=?,eligible=?,accepted=?,last_visit=?,exhausted_at=? WHERE id=?",
  )
    .bind(
      next.pages,
      next.inspected,
      next.eligible,
      next.accepted,
      next.last_visit,
      next.exhausted_at,
      id,
    )
    .run();
  const change = review(next);
  if (change?.status === "retired") await retire(env, id, change.reason);
  else if (change)
    await env.DB.prepare(
      "UPDATE sources SET status=?,status_reason=? WHERE id=?",
    )
      .bind(change.status, change.reason, id)
      .run();
  return { status: change?.status || s.status };
}

// Retiring is reversible: clips keep their records and ratings, they just leave discovery.
export async function retire(env: Env, id: string, reason: string) {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE sources SET status='retired',status_reason=? WHERE id=?",
    ).bind(reason, id),
    env.DB.prepare(
      "UPDATE videos SET discovery_enabled=0,retired_reason='source-retired' WHERE source=? AND discovery_enabled=1",
    ).bind(DISCOVERY_SOURCE + id),
    bump(env),
  ]);
  invalidate();
}
export async function reactivate(env: Env, id: string) {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE sources SET status='active',status_reason='admin',exhausted_at=0 WHERE id=?",
    ).bind(id),
    env.DB.prepare(
      "UPDATE videos SET discovery_enabled=1,retired_reason=NULL WHERE source=? AND retired_reason='source-retired'",
    ).bind(DISCOVERY_SOURCE + id),
    bump(env),
  ]);
  invalidate();
}

// Daily: retire consistently low-rated clips and sources, and recalibrate the
// popularity floor from trusted seed clips.
export async function curate(env: Env) {
  const { clipMinRatings, clipMinSessions, clipRetireScore } = RULES;
  await env.DB.prepare(
    `UPDATE videos SET discovery_enabled=0,retired_reason='low-rated' WHERE discovery_enabled=1 AND retired_reason IS NULL AND id IN (SELECT video_id FROM ratings GROUP BY video_id HAVING COUNT(*)>=? AND COUNT(DISTINCT session_id)>=? AND (SUM(score)+30.0)/(COUNT(*)+10)<=?)`,
  )
    .bind(clipMinRatings, clipMinSessions, clipRetireScore)
    .run();
  await bump(env).run();
  const weak = await env.DB.prepare(
    `SELECT substr(v.source,${DISCOVERY_SOURCE.length + 1}) id FROM ratings r JOIN videos v ON v.id=r.video_id JOIN sources s ON s.id=substr(v.source,${DISCOVERY_SOURCE.length + 1}) WHERE s.status!='retired' GROUP BY v.source HAVING COUNT(*)>=? AND AVG(r.score)<=?`,
  )
    .bind(RULES.sourceMinRatings, RULES.sourceRetireAverage)
    .all<{ id: string }>();
  for (const w of weak.results) await retire(env, w.id, "low-rated");
  const samples = await env.DB.prepare(
    `SELECT v.views, v.likes FROM videos v JOIN sources s ON s.id=substr(v.source,${DISCOVERY_SOURCE.length + 1}) WHERE s.origin='seed' AND v.active=1 AND v.discovery_enabled=1 AND v.views IS NOT NULL`,
  ).all<{ views: number; likes: number | null }>();
  await env.DB.prepare(
    "INSERT OR REPLACE INTO collector_state VALUES('quality',?)",
  )
    .bind(JSON.stringify(calibrate(samples.results)))
    .run();
}

// Admin: per-source health, catalogue browsing and weekly growth per length.
export async function adminSources(env: Env) {
  const s = DISCOVERY_SOURCE.length + 1;
  return (
    await env.DB.prepare(
      `SELECT s.*, COALESCE(v.clips,0) clips, COALESCE(v.short,0) short, COALESCE(v.long,0) long, v.avg_views, r.ratings, r.average FROM sources s
       LEFT JOIN (SELECT substr(source,${s}) sid, COUNT(*) clips, SUM(bucket<=4) short, SUM(bucket>=24) long, CAST(AVG(views) AS INTEGER) avg_views FROM videos WHERE active=1 AND discovery_enabled=1 GROUP BY source) v ON v.sid=s.id
       LEFT JOIN (SELECT substr(v.source,${s}) sid, COUNT(*) ratings, ROUND(AVG(r.score),2) average FROM ratings r JOIN videos v ON v.id=r.video_id GROUP BY v.source) r ON r.sid=s.id
       ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'probation' THEN 1 ELSE 2 END, clips DESC LIMIT 200`,
    ).all()
  ).results;
}
export async function weeklyGrowth(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT bucket, COUNT(*) n FROM videos WHERE active=1 AND discovery_enabled=1 AND added_at>? GROUP BY bucket",
  )
    .bind(Date.now() - 7 * 86400000)
    .all<{ bucket: number; n: number }>();
  const growth = Array(BUCKETS).fill(0);
  for (const r of rows.results) growth[r.bucket - 1] = r.n;
  return growth as number[];
}
export async function adminVideos(env: Env, q: URLSearchParams) {
  const where: string[] = [],
    args: (string | number)[] = [];
  const bucket = Number(q.get("bucket"));
  if (bucket >= 1 && bucket <= 30) {
    where.push("v.bucket=?");
    args.push(bucket);
  }
  const source = q.get("source");
  if (source && validSourceId(source)) {
    where.push("v.source=?");
    args.push(DISCOVERY_SOURCE + source);
  }
  where.push(
    q.get("status") === "retired"
      ? "v.active=1 AND v.discovery_enabled=0 AND v.retired_reason IS NOT NULL"
      : "v.active=1 AND v.discovery_enabled=1",
  );
  const order =
    q.get("sort") === "lowest"
      ? "COALESCE((r.sum+30.0)/(r.count+10),3), v.id"
      : q.get("sort") === "views"
        ? "COALESCE(v.views,0), v.id"
        : "v.added_at DESC, v.id";
  const offset = Math.max(0, Number(q.get("offset")) || 0);
  const rows = await env.DB.prepare(
    `SELECT v.id,v.title,v.creator,v.thumbnail,v.duration,v.bucket,v.source,v.views,v.likes,v.added_at,v.retired_reason,v.demo,COALESCE(r.count,0) count,r.average FROM videos v LEFT JOIN (SELECT video_id, COUNT(*) count, SUM(score) sum, AVG(score) average FROM ratings GROUP BY video_id) r ON r.video_id=v.id WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 49 OFFSET ?`,
  )
    .bind(...args, offset)
    .all();
  return {
    videos: rows.results.slice(0, 48),
    more: rows.results.length > 48,
  };
}
export async function restoreVideo(env: Env, id: string) {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE videos SET discovery_enabled=1,retired_reason=NULL WHERE id=? AND retired_reason IS NOT NULL",
    ).bind(id),
    bump(env),
  ]);
  invalidate();
}
