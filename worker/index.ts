import {
  validateSettings,
  youtubeId,
  fromYouTube,
  type Video,
} from "../shared/model";
import {
  admin,
  challenge,
  collector,
  guest,
  limited,
  sign,
  verify,
} from "./auth";
import {
  decode,
  invalidate,
  pool,
  bumpRatings,
  refreshRatings,
  seedDemo,
  submit,
} from "./catalogue";
import { discoveryEnabled, sourceId, validSourceId } from "../shared/discovery";
import { passesQuality } from "../shared/collection";
import {
  addSources,
  adminSources,
  adminVideos,
  coverage,
  coverageTarget,
  curate,
  quality,
  reactivate,
  recordProgress,
  restoreVideo,
  retire,
  sourceRow,
  weeklyGrowth,
  workPlan,
} from "./sources";
import { HttpError, json, type Env } from "./env";
import { arrivals, keep, rateAlone } from "./arrivals";
import { registerRoom, roomAllowance, storageStats, sweep } from "./objects";
export { WatchRoom, RateLimiter } from "./room";
async function readBody(req: Request, max = 32768) {
  if (Number(req.headers.get("Content-Length")) > max)
    throw new HttpError("Request too large.", 413);
  const reader = req.body?.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  if (reader)
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new HttpError("Request too large.", 413);
      }
      chunks.push(part.value);
    }
  const bytes = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, position);
    position += chunk.byteLength;
  }
  const text = new TextDecoder().decode(bytes);
  try {
    return { text, data: JSON.parse(text) };
  } catch {
    throw new HttpError("Invalid JSON.");
  }
}
async function route(req: Request, env: Env) {
  const u = new URL(req.url),
    path = u.pathname;
  if (path === "/api/health")
    return json({
      ok: true,
      demo: env.DEV_DEMO === "true",
      youtubeConfigured: !!env.YOUTUBE_API_KEY,
    });
  if (path === "/api/guest" && req.method === "POST") {
    await limited(req, env, "guest", 30);
    const { data } = await readBody(req);
    await challenge(req, env, data.challenge);
    const id = crypto.randomUUID();
    return json({
      id,
      token: await sign(env, { sub: id, kind: "guest" }),
      expiresAt: Date.now() + 30 * 86400000,
    });
  }
  if (path.startsWith("/api/collector/")) {
    if (req.method !== "POST") throw new HttpError("Use POST.", 405);
    const { text, data } = await readBody(req);
    await collector(req, env, text);
    if (path === "/api/collector/import") {
      if (
        !data.batchId ||
        typeof data.batchId !== "string" ||
        data.batchId.length > 150 ||
        !Array.isArray(data.items) ||
        data.items.length +
          (Array.isArray(data.missingIds) ? data.missingIds.length : 0) >
          10
      )
        throw new HttpError("Import up to ten records with a batch ID.");
      if (
        await env.DB.prepare("SELECT id FROM imports WHERE id=?")
          .bind(data.batchId)
          .first()
      )
        return json({ duplicate: true });
      const count =
        (await env.DB.prepare(
          "SELECT COALESCE(MAX(rowid),0) count FROM videos",
        ).first<number>("count")) || 0;
      const statements: D1PreparedStatement[] = [];
      const source = String(data.source || "automatic").slice(0, 100),
        registered = sourceId(source);
      let entry = registered ? await sourceRow(env, registered) : null;
      // A playlist the registry hasn't seen yet joins on probation, within the trial cap.
      if (registered && !entry) {
        await addSources(env, [{ id: registered }], "search");
        entry = await sourceRow(env, registered);
      }
      // Trusted seeds keep technical checks only; every other source must pass the
      // popularity floor calibrated from seed clips.
      const gate = entry && entry.origin !== "seed" ? await quality(env) : null;
      let accepted = 0,
        rejected = 0;
      for (const item of data.items) {
        const v = fromYouTube(item, source);
        const id = item?.id;
        if (typeof id !== "string" || !/^[\w-]{11}$/.test(id))
          throw new HttpError("Invalid video ID.");
        if (!v) {
          statements.push(
            env.DB.prepare(
              "UPDATE videos SET active=0,validated_at=? WHERE id=?",
            ).bind(Date.now(), id),
          );
          continue;
        }
        if (gate && !passesQuality(v.views, v.likes, gate)) {
          rejected++;
          continue;
        }
        const discoverable = discoveryEnabled(v.source, entry?.status) ? 1 : 0;
        // Refresh existing records even at the expansion target; guest submissions remain available.
        // Provenance sticks: a refresh, a guest link, an admin/automatic retirement or an
        // already-discoverable playlist membership is never overwritten by a later import.
        const keep =
          "excluded.source='refresh' OR videos.source='guest' OR videos.retired_reason IS NOT NULL OR (videos.source LIKE 'playlist:haiku-v1:%' AND videos.discovery_enabled=1)";
        statements.push(
          env.DB.prepare(
            `INSERT INTO videos(id,title,creator,thumbnail,duration,bucket,language,source,validated_at,active,demo,discovery_enabled,channel_id,views,likes,added_at) SELECT ?,?,?,?,?,?,?,?,?,1,0,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM blocked_videos WHERE id=?) AND (? OR EXISTS(SELECT 1 FROM videos WHERE id=?)) ON CONFLICT(id) DO UPDATE SET title=excluded.title,creator=excluded.creator,thumbnail=excluded.thumbnail,duration=excluded.duration,bucket=excluded.bucket,language=excluded.language,source=CASE WHEN ${keep} THEN videos.source ELSE excluded.source END,validated_at=excluded.validated_at,active=1,discovery_enabled=CASE WHEN ${keep} THEN videos.discovery_enabled ELSE excluded.discovery_enabled END,channel_id=COALESCE(excluded.channel_id,videos.channel_id),views=COALESCE(excluded.views,videos.views),likes=COALESCE(excluded.likes,videos.likes) WHERE NOT EXISTS(SELECT 1 FROM blocked_videos WHERE id=excluded.id)`,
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
            discoverable,
            v.channelId ?? null,
            v.views ?? null,
            v.likes ?? null,
            Date.now(),
            v.id,
            count < (Number(env.CATALOGUE_TARGET) || 10000) ? 1 : 0,
            v.id,
          ),
        );
        accepted++;
      }
      if (Array.isArray(data.missingIds))
        for (const id of data.missingIds.slice(0, 10))
          statements.push(
            env.DB.prepare(
              "UPDATE videos SET active=0,validated_at=? WHERE id=?",
            ).bind(Date.now(), id),
          );
      const recordCount = statements.length;
      statements.push(
        env.DB.prepare("INSERT INTO imports VALUES(?,?)").bind(
          data.batchId,
          Date.now(),
        ),
        env.DB.prepare(
          "UPDATE meta SET value=value+1 WHERE key='catalogue_version'",
        ),
      );
      const results = await env.DB.batch(statements);
      invalidate();
      // "accepted" means clips new to the catalogue. Rows are never deleted, so the rowid
      // growth across the batch counts inserts; re-sent clips only refresh metadata.
      const after =
        (await env.DB.prepare(
          "SELECT COALESCE(MAX(rowid),0) count FROM videos",
        ).first<number>("count")) || 0;
      return json({
        accepted: Math.max(0, after - count),
        updated: results
          .slice(0, recordCount)
          .reduce((sum, result) => sum + (result.meta.changes || 0), 0),
        rejected,
        expansionPaused: count >= Number(env.CATALOGUE_TARGET),
      });
    }
    if (path === "/api/collector/plan")
      return json(await workPlan(env, Number(data.maxPages) || 12));
    if (path === "/api/collector/progress")
      return json(await recordProgress(env, data));
    if (path === "/api/collector/refresh") {
      // Clips without popularity stats are refreshed first, which backfills them.
      const rows = await env.DB.prepare(
        "SELECT id FROM videos WHERE demo=0 AND (validated_at<? OR (active=1 AND views IS NULL)) ORDER BY views IS NOT NULL, validated_at LIMIT ?",
      )
        .bind(
          Date.now() - 21 * 86400000,
          Math.min(250, Number(data.limit) || 250),
        )
        .all();
      const count =
        (await env.DB.prepare(
          "SELECT COALESCE(MAX(rowid),0) count FROM videos",
        ).first<number>("count")) || 0;
      return json({
        ids: rows.results.map((r) => r.id),
        expansionPaused: count >= Number(env.CATALOGUE_TARGET),
      });
    }
    if (path === "/api/collector/health") {
      const value = JSON.stringify({ ...data, at: Date.now() });
      const statements = [
        env.DB.prepare(
          "INSERT OR REPLACE INTO collector_state VALUES('health',?)",
        ).bind(value),
      ];
      if (data.ok === true)
        statements.push(
          env.DB.prepare(
            "INSERT OR REPLACE INTO collector_state VALUES('last_success',?)",
          ).bind(value),
        );
      await env.DB.batch(statements);
      return json({ ok: true });
    }
    throw new HttpError("Not found.", 404);
  }
  if (path.startsWith("/api/admin")) {
    await admin(req, env);
    if (path === "/api/admin" && req.method === "GET") {
      const [reports, health, counts, results, lastSuccess, sources, growth] =
        await Promise.all([
          env.DB.prepare(
            "SELECT * FROM reports WHERE resolved=0 ORDER BY at DESC LIMIT 100",
          ).all(),
          env.DB.prepare(
            "SELECT value FROM collector_state WHERE key='health'",
          ).first<string>("value"),
          coverage(env),
          env.DB.prepare(
            "SELECT id,at FROM room_results ORDER BY at DESC LIMIT 20",
          ).all(),
          env.DB.prepare(
            "SELECT value FROM collector_state WHERE key='last_success'",
          ).first<string>("value"),
          adminSources(env),
          weeklyGrowth(env),
        ]);
      return json({
        reports: reports.results,
        health: health ? JSON.parse(health) : null,
        lastSuccess: lastSuccess ? JSON.parse(lastSuccess) : null,
        coverage: counts.map((count, i) => ({
          bucket: i + 1,
          count,
          added: growth[i],
        })),
        target: coverageTarget(env),
        quality: await quality(env),
        sources,
        rooms: results.results,
        storage: await storageStats(env),
      });
    }
    // Lets the frontend show owner controls after Cloudflare Access sign-in.
    if (path === "/api/admin/me" && req.method === "GET")
      return json({ owner: true });
    if (path === "/api/admin/videos" && req.method === "GET")
      return json(await adminVideos(env, u.searchParams));
    const { data } = await readBody(req);
    if (path === "/api/admin/block") {
      // One clip or a bulk selection of up to 50.
      const ids: unknown[] = Array.isArray(data.videoIds)
        ? data.videoIds.slice(0, 50)
        : [data.videoId];
      if (!ids.length || ids.some((id) => !/^[\w-]{11}$/.test(String(id))))
        throw new HttpError("Invalid video ID.");
      const reason = String(data.reason || "Removed").slice(0, 300);
      await env.DB.batch([
        ...ids.flatMap((id) => [
          env.DB.prepare(
            "INSERT OR REPLACE INTO blocked_videos VALUES(?,?,?)",
          ).bind(id, reason, Date.now()),
          env.DB.prepare("UPDATE videos SET active=0 WHERE id=?").bind(id),
          env.DB.prepare("UPDATE reports SET resolved=1 WHERE video_id=?").bind(
            id,
          ),
        ]),
        env.DB.prepare(
          "UPDATE meta SET value=value+1 WHERE key='catalogue_version'",
        ),
      ]);
      invalidate();
      return json({ ok: true, removed: ids.length });
    }
    if (path === "/api/admin/source") {
      const id = String(data.id || "");
      if (!validSourceId(id) || !(await sourceRow(env, id)))
        throw new HttpError("Unknown source.");
      if (data.action === "retire") await retire(env, id, "admin");
      else if (data.action === "activate") await reactivate(env, id);
      else throw new HttpError("Choose retire or activate.");
      return json({ ok: true });
    }
    if (path === "/api/admin/sweep") return json(await sweep(env, 500));
    if (path === "/api/admin/keep") {
      await keep(env, data.videoId, data.kept !== false);
      return json({ ok: true });
    }
    if (path === "/api/admin/restore") {
      if (!/^[\w-]{11}$/.test(data.videoId))
        throw new HttpError("Invalid video ID.");
      await restoreVideo(env, data.videoId);
      return json({ ok: true });
    }
    if (path === "/api/admin/resolve") {
      await env.DB.prepare("UPDATE reports SET resolved=1 WHERE id=?")
        .bind(data.id)
        .run();
      return json({ ok: true });
    }
    throw new HttpError("Not found.", 404);
  }
  if (
    req.method === "GET" &&
    ["/api/catalogue", "/api/capacity", "/api/leaderboards"].includes(path)
  ) {
    const max = Number(u.searchParams.get("max") || 30),
      min = Number(u.searchParams.get("min") || 1);
    const rule = validateSettings({
      mode: "browse",
      format: "hand",
      rule: { kind: u.searchParams.get("kind") || "max", min, max },
      maxPlayers: 16,
      language: u.searchParams.get("language") || "english",
    }).rule;
    const videos = await pool(
      env,
      rule,
      u.searchParams.get("language") || "english",
    );
    if (path === "/api/capacity")
      return json({
        count: videos.length,
        handPlayers: Math.min(16, Math.floor(videos.length / 10)),
      });
    if (path === "/api/leaderboards") {
      const buckets = Array.from({ length: 30 }, (_, i) => {
        const matches = videos
          .filter((v) => v.bucket === i + 1)
          .sort((a, b) => (b.score || 0) - (a.score || 0));
        return {
          bucket: i + 1,
          count: matches.length,
          winner: matches[0] || null,
        };
      });
      return json(buckets);
    }
    const offset = Math.max(0, Number(u.searchParams.get("offset")) || 0),
      limit = Math.min(
        100,
        Math.max(1, Number(u.searchParams.get("limit")) || 30),
      );
    const requestedIds = u.searchParams.get("ids");
    const ids = requestedIds ? requestedIds.split(",") : undefined;
    if (ids && (ids.length > 30 || ids.some((id) => !/^[\w-]{11}$/.test(id))))
      throw new HttpError("Request at most 30 valid video IDs.");
    const selection = ids
      ? videos.filter((video) => ids.includes(video.id))
      : videos;
    return json({
      videos: selection.slice(offset, offset + limit),
      total: selection.length,
    });
  }
  const roomMatch = /^\/api\/rooms\/([a-f0-9]{8})(?:\/(.*))?$/.exec(path);
  if (roomMatch?.[2] === "ws") {
    if (req.headers.get("Upgrade") !== "websocket")
      throw new HttpError("WebSocket required.", 426);
    const ticket = await verify(env, u.searchParams.get("ticket") || "");
    if (
      ticket.kind !== "socket" ||
      ticket.room !== roomMatch[1] ||
      typeof ticket.sub !== "string"
    )
      throw new HttpError("Invalid room ticket.", 401);
    const headers = new Headers(req.headers);
    headers.set("X-Guest-Id", ticket.sub);
    headers.set("X-Ticket-Nonce", String(ticket.nonce));
    return env.ROOMS.get(env.ROOMS.idFromName(roomMatch[1])).fetch(
      new Request("https://room/ws", { headers }),
    );
  }
  const id = await guest(req, env);
  if (path === "/api/guest/me" && req.method === "GET") return json({ id });
  if (path === "/api/guest/renew" && req.method === "POST")
    return json({
      id,
      token: await sign(env, { sub: id, kind: "guest" }),
      expiresAt: Date.now() + 30 * 86400000,
    });
  if (path === "/api/guest/delete" && req.method === "POST") {
    const rated = await env.DB.prepare(
      "SELECT video_id FROM ratings WHERE guest_id=?",
    )
      .bind(id)
      .all<{ video_id: string }>();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM ratings WHERE guest_id=?").bind(id),
      ...refreshRatings(
        env,
        rated.results.map((r) => r.video_id),
      ),
      bumpRatings(env),
      env.DB.prepare("DELETE FROM reports WHERE guest_id=?").bind(id),
    ]);
    return json({ ok: true });
  }
  if (path === "/api/submit" && req.method === "POST") {
    await limited(req, env, "submit", 5);
    await limited(req, env, "submit-guest", 5, id);
    const { data } = await readBody(req);
    await challenge(req, env, data.challenge);
    return json(await submit(env, youtubeId(String(data.url || ""))));
  }
  if (path === "/api/arrivals" && req.method === "GET")
    return json(
      await arrivals(
        env,
        id,
        Math.max(0, Math.min(600, Number(u.searchParams.get("offset")) || 0)),
      ),
    );
  if (path === "/api/rate" && req.method === "POST") {
    await limited(req, env, "rate", 40, id);
    const { data } = await readBody(req);
    await rateAlone(env, id, data.videoId, data.score);
    return json({ ok: true });
  }
  if (path === "/api/report" && req.method === "POST") {
    await limited(req, env, "report", 5, id);
    const { data } = await readBody(req);
    if (!/^[\w-]{11}$/.test(data.videoId) || !String(data.reason || "").trim())
      throw new HttpError("Choose a video and report reason.");
    await env.DB.prepare("INSERT INTO reports VALUES(?,?,?,?,?,0)")
      .bind(
        crypto.randomUUID(),
        data.videoId,
        id,
        String(data.reason).slice(0, 300),
        Date.now(),
      )
      .run();
    return json({ ok: true });
  }
  if (path === "/api/rooms" && req.method === "POST") {
    await limited(req, env, "rooms", 5);
    await roomAllowance(env);
    const { data } = await readBody(req);
    const settings = validateSettings(data.settings);
    const rid = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
    const doId = env.ROOMS.idFromName(rid);
    const created = await env.ROOMS.get(doId).fetch("https://room/create", {
      method: "POST",
      headers: { "X-Guest-Id": id },
      body: JSON.stringify({
        id: rid,
        name: String(data.name || "Guest").slice(0, 24),
        settings,
      }),
    });
    if (created.ok) await registerRoom(env, rid, doId.toString());
    return created;
  }
  if (roomMatch) {
    const rid = roomMatch[1],
      action = roomMatch[2] || "snapshot";
    if (action === "ticket" && req.method === "POST") {
      const check = await env.ROOMS.get(env.ROOMS.idFromName(rid)).fetch(
        "https://room/snapshot",
        { headers: { "X-Guest-Id": id } },
      );
      if (!check.ok) return check;
      return json({
        ticket: await sign(
          env,
          { kind: "socket", sub: id, room: rid, nonce: crypto.randomUUID() },
          "30s",
        ),
      });
    }
    if (action === "join" && req.method === "POST") {
      await limited(req, env, "join", 30);
      const { data } = await readBody(req);
      return env.ROOMS.get(env.ROOMS.idFromName(rid)).fetch(
        "https://room/join",
        {
          method: "POST",
          headers: { "X-Guest-Id": id },
          body: JSON.stringify({
            name: String(data.name || "Guest").slice(0, 24),
          }),
        },
      );
    }
    if (action === "snapshot" && req.method === "GET")
      return env.ROOMS.get(env.ROOMS.idFromName(rid)).fetch(
        "https://room/snapshot",
        { headers: { "X-Guest-Id": id } },
      );
  }
  throw new HttpError("Not found.", 404);
}
export default {
  async fetch(req: Request, env: Env) {
    const origin = req.headers.get("Origin");
    const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
    if (origin && !allowed.includes(origin))
      return json({ error: "This website origin is not allowed." }, 403);
    const cors = {
      "Access-Control-Allow-Origin": origin || allowed[0] || "",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      Vary: "Origin",
    };
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: cors });
    try {
      if (env.DEV_DEMO === "true") await seedDemo(env);
      const response = await route(req, env);
      if (response.status === 101) return response;
      const headers = new Headers(response.headers);
      Object.entries(cors).forEach(([k, v]) => headers.set(k, v));
      headers.set("Cache-Control", "no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(response.body, { status: response.status, headers });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 400;
      const response = json(
        { error: e instanceof Error ? e.message : "Request failed." },
        status,
      );
      Object.entries(cors).forEach(([k, v]) => response.headers.set(k, v));
      return response;
    }
  },
  async scheduled(_event: ScheduledController, env: Env) {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE videos SET active=0,title='Metadata expired',creator='',thumbnail='',duration=1,bucket=1,language='unknown' WHERE validated_at<?",
      ).bind(Date.now() - 30 * 86400000),
      env.DB.prepare("DELETE FROM room_results WHERE at<?").bind(
        Date.now() - 30 * 86400000,
      ),
      env.DB.prepare("DELETE FROM imports WHERE at<?").bind(
        Date.now() - 7 * 86400000,
      ),
      env.DB.prepare("DELETE FROM rating_events WHERE at<?").bind(
        Date.now() - 31 * 86400000,
      ),
      env.DB.prepare(
        "UPDATE meta SET value=value+1 WHERE key='catalogue_version'",
      ),
    ]);
    invalidate();
    await curate(env);
    invalidate();
    await sweep(env);
  },
};
