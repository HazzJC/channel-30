import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHmac, randomUUID } from "node:crypto";
const base = process.env.SMOKE_API || "http://127.0.0.1:8787";
assert.match(
  base,
  /^http:\/\/(127\.0\.0\.1|localhost):\d+$/,
  "Smoke tests run only on the local demo.",
);
const origin = "http://127.0.0.1:5173";
async function api(path, body, session) {
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: origin,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${data.error}`);
  return data;
}
assert.equal(
  (await api("/api/health")).demo,
  true,
  "Enable the local simulation before smoke testing.",
);
const sessions = [await api("/api/guest", {}), await api("/api/guest", {})];
const catalogue = await api("/api/catalogue?kind=exact&min=1&max=1&limit=100");
assert.ok(catalogue.total >= 2);
const filteredCatalogue = await api(
  `/api/catalogue?ids=${catalogue.videos[0].id}`,
);
assert.equal(filteredCatalogue.total, 1);
assert.equal(filteredCatalogue.videos[0].id, catalogue.videos[0].id);
const settings = {
  mode: "tournament",
  format: "favourite",
  rule: { kind: "exact", min: 1, max: 1 },
  maxPlayers: 16,
  language: "english",
};
const room = await api(
  "/api/rooms",
  { name: "Smoke host", settings },
  sessions[0],
);
await api(`/api/rooms/${room.id}/join`, { name: "Smoke friend" }, sessions[1]);
const clients = [];
async function socket(session, roomId = room.id) {
  const { ticket } = await api(`/api/rooms/${roomId}/ticket`, {}, session);
  const ws = new WebSocket(
    base.replace("http:", "ws:") + `/api/rooms/${roomId}/ws?ticket=${ticket}`,
  );
  const c = { ws, view: undefined, error: undefined };
  clients.push(c);
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "snapshot") c.view = m.room;
    if (m.type === "error") c.error = m.error;
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  await wait(() => c.view);
  return c;
}
async function wait(condition, ms = 10000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms)
      throw new Error("Timed out waiting for room state.");
    await new Promise((r) => setTimeout(r, 30));
  }
}
async function send(c, type, data = {}) {
  const version = c.view.version;
  c.error = undefined;
  c.ws.send(JSON.stringify({ id: randomUUID(), type, ...data }));
  await wait(() => c.error || c.view.version > version);
  if (c.error) throw new Error(c.error);
}
try {
  const [host, friend] = await Promise.all(sessions.map((s) => socket(s)));
  await send(host, "deal");
  await wait(() => friend.view.phase === "draft");
  assert.equal(friend.view.hand.length, 0);
  assert.equal("picks" in friend.view, false);
  await send(host, "nominate", { videoId: catalogue.videos[0].id });
  await send(friend, "nominate", { videoId: catalogue.videos[1].id });
  await send(host, "lock");
  assert.equal(
    host.view.entries.every((e) => !e.owner),
    true,
  );
  assert.equal(
    host.view.entries.some((e) => sessions.some((s) => s.id === e.id)),
    false,
  );
  async function watch() {
    await wait(() => friend.view.round?.id === host.view.round.id);
    const roundId = host.view.round.id;
    await send(host, "ready", { roundId });
    await send(friend, "ready", { roundId });
    await send(host, "start", { roundId });
    await wait(() => host.view.phase === "playing", 7000);
    await new Promise((r) => setTimeout(r, 1000));
    await send(host, "ended", { roundId });
    await send(friend, "ended", { roundId });
  }
  await watch();
  await wait(() => host.view.phase === "results");
  await send(host, "advance");
  await watch();
  await wait(() => host.view.phase === "voting");
  const match = host.view.matches[host.view.matchIndex];
  await send(host, "vote", { matchId: match.id, choice: match.a });
  await send(friend, "vote", { matchId: match.id, choice: match.a });
  await wait(() => host.view.phase === "results");
  await send(host, "advance");
  assert.equal(host.view.phase, "complete");
  assert.equal(
    host.view.entries.every((e) => e.owner),
    true,
  );
  const snapshot = await api(
    `/api/rooms/${room.id}/snapshot`,
    undefined,
    sessions[0],
  );
  assert.equal(snapshot.champion, host.view.champion);
  // Verify signed import idempotence, immediate acceptance, and removal persistence.
  const vars = readFileSync(".dev.vars", "utf8");
  const secret = /^COLLECTOR_SECRET=(.+)$/m.exec(vars)?.[1].trim();
  assert.ok(secret);
  async function signed(path, data) {
    const body = JSON.stringify(data),
      stamp = String(Date.now());
    const signature = createHmac("sha256", secret)
      .update(`${stamp}.${path}.${body}`)
      .digest("hex");
    const r = await fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Timestamp": stamp,
        "X-Signature": signature,
      },
      body,
    });
    const result = await r.json();
    assert.equal(r.ok, true, JSON.stringify(result));
    return result;
  }
  const item = {
    id: "smoke" + randomUUID().replaceAll("-", "").slice(0, 6),
    snippet: {
      title: "Metadata-only smoke fixture",
      channelTitle: "Test fixture",
      liveBroadcastContent: "none",
      defaultAudioLanguage: "en",
    },
    contentDetails: { duration: "PT5.5S" },
    status: { privacyStatus: "public", embeddable: true },
  };
  const batch = { batchId: randomUUID(), source: "smoke-test", items: [item] };
  const accepted = await signed("/api/collector/import", batch);
  assert.equal(accepted.accepted, 1);
  assert.equal((await signed("/api/collector/import", batch)).duplicate, true);
  const found = await api("/api/catalogue?kind=exact&min=6&max=6&limit=100");
  assert.ok(found.videos.find((v) => v.id === item.id));
  const preferenceItem = {
    ...item,
    id: "prefe" + randomUUID().replaceAll("-", "").slice(0, 6),
  };
  await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "automatic",
    items: [preferenceItem],
  });
  await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "refresh",
    items: [preferenceItem],
  });
  assert.equal(
    (await api("/api/catalogue?kind=exact&min=6&max=6&limit=100")).videos.some(
      (v) => v.id === preferenceItem.id,
    ),
    false,
    "Refresh must not restore the generic feed.",
  );
  preferenceItem.snippet = {
    ...preferenceItem.snippet,
    title: "an inexplicable rectangle",
  };
  await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "playlist:haiku-v1:PLYb74g1gGQ0wmPN8vemhi49o6yu9TNOGm",
    items: [preferenceItem],
  });
  assert.equal(
    (await api("/api/catalogue?kind=exact&min=6&max=6&limit=100")).videos.some(
      (v) => v.id === preferenceItem.id,
    ),
    true,
  );
  preferenceItem.snippet.title = "car doggo";
  await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "playlist:haiku-v1:PLYb74g1gGQ0wmPN8vemhi49o6yu9TNOGm",
    items: [preferenceItem],
  });
  await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "refresh",
    items: [preferenceItem],
  });
  assert.equal(
    (await api("/api/catalogue?kind=exact&min=6&max=6&limit=100")).videos.some(
      (v) => v.id === preferenceItem.id,
    ),
    true,
    "Playlist-backed clips must not be removed just because a title mentions an animal.",
  );
  await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "automatic:absurdist-v1",
    items: [preferenceItem],
  });
  assert.equal(
    (await api("/api/catalogue?kind=exact&min=6&max=6&limit=100")).videos.some(
      (v) => v.id === preferenceItem.id,
    ),
    true,
    "A delayed legacy import must not erase confirmed community playlist membership.",
  );
  // Gap-targeted collection: plan, trial sources, popularity gate, promotion, curation.
  const work = await signed("/api/collector/plan", { maxPages: 12 });
  assert.equal(work.deficits.length, 30);
  assert.ok(work.visits.length > 0 && work.visits.length <= 12);
  assert.ok(
    work.query,
    "A short catalogue must aim a playlist search at its gaps.",
  );
  const trial = "PLsmoke" + randomUUID().replaceAll("-", "").slice(0, 12);
  const discovered = await signed("/api/collector/progress", {
    discovered: [{ id: trial, title: "Smoke trial playlist" }],
  });
  assert.equal(discovered.added, 1);
  const trialClip = (id, views) => ({
    ...item,
    id,
    snippet: {
      ...item.snippet,
      title: "Trial clip",
      channelId: "UC" + "s".repeat(22),
    },
    contentDetails: { duration: "PT27S" },
    statistics: { viewCount: String(views), likeCount: String(views / 20) },
  });
  const popular = "trial" + randomUUID().replaceAll("-", "").slice(0, 6),
    obscure = "trial" + randomUUID().replaceAll("-", "").slice(0, 6);
  const gated = await signed("/api/collector/import", {
    batchId: randomUUID(),
    source: "playlist:haiku-v1:" + trial,
    items: [trialClip(popular, 250000), trialClip(obscure, 12)],
  });
  assert.equal(gated.accepted, 1);
  assert.equal(
    gated.rejected,
    1,
    "Trial sources must pass the popularity floor.",
  );
  const inPool = async (id) =>
    (
      await api("/api/catalogue?kind=exact&min=27&max=27&limit=100")
    ).videos.some((v) => v.id === id);
  assert.equal(await inPool(popular), true);
  assert.equal(await inPool(obscure), false);
  const promoted = await signed("/api/collector/progress", {
    source: trial,
    inspected: 60,
    eligible: 20,
    accepted: 20,
    exhausted: false,
  });
  assert.equal(promoted.status, "active");
  const dashboard = await api("/api/admin");
  assert.equal(dashboard.coverage.length, 30);
  assert.ok(dashboard.target >= 1);
  assert.equal(dashboard.sources.find((s) => s.id === trial)?.status, "active");
  const browsed = await api(`/api/admin/videos?source=${trial}`);
  assert.deepEqual(
    browsed.videos.map((v) => v.id),
    [popular],
  );
  await api("/api/admin/source", { id: trial, action: "retire" });
  assert.equal(
    await inPool(popular),
    false,
    "Retiring a source retires its clips.",
  );
  await api("/api/admin/source", { id: trial, action: "activate" });
  assert.equal(await inPool(popular), true, "Reactivation restores them.");
  await api("/api/admin/block", {
    videoIds: [popular, obscure],
    reason: "Smoke bulk removal",
  });
  assert.equal(await inPool(popular), false);
  await api("/api/admin/block", {
    videoId: item.id,
    reason: "Remove synthetic test metadata",
  });
  await signed("/api/collector/import", { ...batch, batchId: randomUUID() });
  assert.equal(
    (await api("/api/catalogue?kind=exact&min=6&max=6&limit=100")).videos.some(
      (v) => v.id === item.id,
    ),
    false,
  );
  const denied = await fetch(base + "/api/collector/import", {
    method: "POST",
    body: JSON.stringify(batch),
  });
  assert.equal(denied.status, 401);
  const handSettings = {
    ...settings,
    format: "hand",
    rule: { kind: "max", min: 1, max: 30 },
  };
  const full = await api(
    "/api/rooms",
    { name: "Full-room host", settings: handSettings },
    sessions[0],
  );
  const participants = [...sessions];
  for (let i = 2; i < 16; i++) participants.push(await api("/api/guest", {}));
  for (let i = 1; i < 16; i++)
    await api(
      `/api/rooms/${full.id}/join`,
      { name: `Player ${i}` },
      participants[i],
    );
  const fullHost = await socket(participants[0], full.id);
  await send(fullHost, "deal");
  const hands = await Promise.all(
    participants.map((s) =>
      api(`/api/rooms/${full.id}/snapshot`, undefined, s),
    ),
  );
  assert.ok(
    hands.every(
      (v) =>
        v.hand.length === 10 &&
        !("hands" in v) &&
        v.hand.every((card) => !("score" in card)),
    ),
  );
  assert.equal(
    new Set(hands.flatMap((v) => v.hand.map((card) => card.id))).size,
    160,
  );
  const browse = await api(
    "/api/rooms",
    { name: "Rating check", settings: { ...handSettings, mode: "browse" } },
    sessions[0],
  );
  const viewer = await socket(sessions[0], browse.id);
  await send(viewer, "next", { target: "1" });
  const rId = viewer.view.round.id,
    vId = viewer.view.round.video.id;
  const before = (
    await api("/api/catalogue?kind=exact&min=1&max=1&limit=100")
  ).videos.find((v) => v.id === vId);
  await send(viewer, "ready", { roundId: rId });
  await send(viewer, "start", { roundId: rId });
  await wait(() => viewer.view.phase === "playing", 7000);
  await new Promise((r) => setTimeout(r, 1000));
  await send(viewer, "ended", { roundId: rId });
  await send(viewer, "rate", { roundId: rId, score: 5 });
  await send(viewer, "rate", { roundId: rId, score: 2 });
  await new Promise((r) => setTimeout(r, 200));
  const after = (
    await api("/api/catalogue?kind=exact&min=1&max=1&limit=100")
  ).videos.find((v) => v.id === vId);
  assert.equal(after.count, before.count + 1);
  assert.ok(
    Math.abs(
      after.average * after.count - (before.average * before.count + 2),
    ) < 0.00001,
  );
  // New arrivals: newest first, rated alone (replaceable), kept and removed by the owner.
  const fresh = await api("/api/arrivals", undefined, sessions[1]);
  assert.ok(fresh.videos.length > 0);
  assert.ok(fresh.videos[0].addedAt >= fresh.videos.at(-1).addedAt);
  const pick = fresh.videos[0];
  await api("/api/rate", { videoId: pick.id, score: 4 }, sessions[1]);
  await api("/api/rate", { videoId: pick.id, score: 5 }, sessions[1]);
  await assert.rejects(
    api("/api/rate", { videoId: pick.id, score: 9 }, sessions[1]),
    /1 to 5/,
  );
  const rated = (
    await api("/api/arrivals", undefined, sessions[1])
  ).videos.find((v) => v.id === pick.id);
  assert.equal(rated.mine, 5);
  assert.equal(rated.count, pick.count + 1);
  assert.equal((await api("/api/admin/me")).owner, true);
  await api("/api/admin/keep", { videoId: pick.id });
  assert.equal(
    (await api("/api/arrivals", undefined, sessions[1])).videos.find(
      (v) => v.id === pick.id,
    ).kept,
    true,
  );
  await api("/api/admin/block", { videoId: pick.id, reason: "Off-taste" });
  assert.ok(
    !(await api("/api/arrivals", undefined, sessions[1])).videos.some(
      (v) => v.id === pick.id,
    ),
  );
  console.log(
    "PASS: two-client tournament, 16-player private disjoint hands, readiness, anonymous ballots, champion persistence, replaceable public ratings, signed automatic imports, deduplication, blocked re-ingestion, gap-targeted plans, trial-source popularity gating and promotion, source retirement and reactivation, admin browsing and bulk removal, new arrivals with solo ratings and owner keep/remove, and collector authentication.",
  );
} finally {
  clients.forEach((c) => c.ws.close());
}
