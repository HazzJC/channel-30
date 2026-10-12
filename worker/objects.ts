// Keeps Durable Object storage tidy and inside the free tier. Cloudflare offers no
// way to list or wipe objects from inside a Worker, so the app records the rooms it
// creates in D1, and the daily job asks old ones to delete themselves if they're done.
import { HttpError, type Env } from "./env";

const DAY = 86400000;
// Each room costs a few hundred storage writes at most; the free tier allows
// 100,000 a day, so this leaves plenty of headroom for long sessions.
const DEFAULT_ROOM_CAP = 300;

export async function roomAllowance(env: Env) {
  const cap = Number(env.ROOM_DAILY_CAP) || DEFAULT_ROOM_CAP;
  const made =
    (await env.DB.prepare(
      "SELECT COUNT(*) n FROM objects WHERE ns='room' AND created_at>=?",
    )
      .bind(Date.now() - DAY)
      .first<number>("n")) || 0;
  if (made >= cap)
    throw new HttpError(
      "Clip Clash has hit today’s room limit on its free hosting. Join an existing room, or try again tomorrow.",
      503,
    );
}

export async function registerRoom(env: Env, room: string, doId: string) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO objects(ns,do_id,room,created_at) VALUES('room',?,?,?)",
  )
    .bind(doId, room, Date.now())
    .run();
}

// Wakes stale objects in small batches; each deletes its own storage if it's
// finished, and its registry row goes with it.
export async function sweep(env: Env, limit = 200) {
  const rows = await env.DB.prepare(
    "SELECT ns, do_id FROM objects WHERE created_at<? ORDER BY created_at LIMIT ?",
  )
    .bind(Date.now() - DAY - 3600000, limit)
    .all<{ ns: string; do_id: string }>();
  let removed = 0,
    kept = 0;
  for (const { ns, do_id } of rows.results) {
    const space = ns === "room" ? env.ROOMS : env.LIMITER;
    try {
      const res = await space
        .get(space.idFromString(do_id))
        .fetch("https://internal/sweep", { method: "POST" });
      const { gone } = (await res.json()) as { gone: boolean };
      if (gone) {
        await env.DB.prepare("DELETE FROM objects WHERE ns=? AND do_id=?")
          .bind(ns, do_id)
          .run();
        removed++;
      } else kept++;
    } catch {
      kept++; // try again tomorrow
    }
  }
  return { checked: rows.results.length, removed, kept };
}

export async function storageStats(env: Env) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) tracked, SUM(CASE WHEN created_at>=? THEN 1 ELSE 0 END) today FROM objects WHERE ns=room",
  )
    .bind(Date.now() - DAY)
    .first<{ tracked: number; today: number | null }>();
  return {
    roomsTracked: row?.tracked || 0,
    roomsToday: row?.today || 0,
    roomCap: Number(env.ROOM_DAILY_CAP) || DEFAULT_ROOM_CAP,
  };
}
