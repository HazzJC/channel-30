import {
  eligible,
  shuffle,
  validateSettings,
  votingTime,
  type Command,
  type Entry,
  type Match,
  type RoomState,
  type RoomView,
  type Settings,
  type Video,
} from "./model";
export function newRoom(
  id: string,
  host: string,
  name: string,
  settings: Settings,
  now = Date.now(),
): RoomState {
  return {
    id,
    host,
    settings: structuredClone(settings),
    members: [
      { id: host, name, joinedAt: now, connected: true, spectator: false },
    ],
    phase: "lobby",
    hands: {},
    picks: {},
    entries: [],
    matches: [],
    matchIndex: 0,
    matchClip: 0,
    votes: {},
    matchWatched: {},
    voteAttempt: 0,
    seen: [],
    creators: [],
    ratings: {},
    outbox: [],
    commandIds: [],
    version: 0,
    lastActive: now,
    roster: [],
  };
}
export function join(s: RoomState, id: string, name: string, now = Date.now()) {
  if (s.closed) throw new Error("This room has expired.");
  let m = s.members.find((m) => m.id === id);
  if (m) {
    m.connected = true;
    delete m.disconnectedAt;
    return;
  }
  if (s.members.length >= s.settings.maxPlayers)
    throw new Error("This room is full.");
  const spectator = s.settings.mode === "tournament" && s.phase !== "lobby";
  s.members.push({
    id,
    name: name.trim().slice(0, 24) || "Guest",
    joinedAt: now,
    connected: true,
    spectator,
  });
  // Someone arriving while the room loads the next clip watches it with everyone.
  if (!spectator && s.phase === "ready" && s.round) s.round.expected.push(id);
}
// Viewers who have been disconnected this long stop holding up the room.
export const DROP_ABSENT_AFTER = 10000;
// Everyone's player is loaded: count down together, no host click needed.
function startIfReady(s: RoomState, now: number) {
  const r = s.round;
  if (
    s.phase !== "ready" ||
    !r?.expected.length ||
    r.expected.some((id) => !r.ready.includes(id))
  )
    return;
  r.startedAt = now + 3000;
  s.phase = "countdown";
}
export function absentSince(s: RoomState, id: string) {
  const m = s.members.find((m) => m.id === id);
  return m && !m.connected && m.disconnectedAt ? m.disconnectedAt : undefined;
}
// When the room next needs to wake up, or undefined if never. Only future times
// count: anything already due was handled by tick(), and an overdue time tick can't
// act on (say every viewer has left mid-clip) must never make the alarm spin. Failed
// rating syncs retry with backoff rather than every few seconds forever.
export function nextWake(s: RoomState, now: number, outboxRetries = 0) {
  const retry = s.outbox.length
    ? now + Math.min(300000, 5000 * 2 ** outboxRetries)
    : Infinity;
  if (s.closed) return Number.isFinite(retry) ? retry : undefined;
  const times = [s.lastActive + 86400001, retry];
  const empty = emptySince(s);
  if (empty !== undefined) times.push(empty + EMPTY_ROOM_CLOSES_AFTER + 1);
  if (s.phase === "countdown" && s.round?.startedAt)
    times.push(s.round.startedAt);
  if (s.voteDeadline) times.push(s.voteDeadline);
  const host = s.members.find((m) => m.id === s.host);
  if (
    host &&
    !host.connected &&
    host.disconnectedAt &&
    s.members.some((m) => m.connected && !m.spectator)
  )
    times.push(host.disconnectedAt + 30001);
  if (s.round && ["ready", "playing", "rating"].includes(s.phase))
    for (const id of s.round.expected) {
      const since = absentSince(s, id);
      if (since !== undefined) times.push(since + DROP_ABSENT_AFTER + 1);
    }
  const due = Math.min(...times.filter((t) => t > now));
  return Number.isFinite(due) ? Math.max(due, now + 250) : undefined;
}
function dropAbsent(s: RoomState, now: number) {
  const r = s.round;
  if (!r || !["ready", "playing", "rating"].includes(s.phase)) return;
  const keep = r.expected.filter((id) => {
    const since = absentSince(s, id);
    return since === undefined || now - since < DROP_ABSENT_AFTER;
  });
  if (!keep.length || keep.length === r.expected.length) return;
  r.expected = keep;
  s.notice = "Carrying on without a disconnected viewer.";
  if (s.phase === "ready") startIfReady(s, now);
  else if (s.phase === "playing" && keep.every((id) => r.ended.includes(id)))
    completePlayback(s, now);
  else if (
    s.phase === "rating" &&
    keep.every((id) => s.ratings[r.video.id]?.[id])
  )
    s.phase = "results";
}
export function prepare(s: RoomState, v: Video, now: number, retries = 0) {
  s.round = {
    id: crypto.randomUUID(),
    video: v,
    expected: s.members
      .filter((m) => m.connected && !m.spectator)
      .map((m) => m.id),
    ready: [],
    ended: [],
    failed: [],
    preparedAt: now,
    retries,
  };
  s.phase = "ready";
  s.notice = undefined;
}
function active(s: RoomState) {
  return s.members.filter((m) => !m.spectator);
}
function bracketRound(
  entries: Entry[],
  round: number,
  random: () => number,
): Match[] {
  const size = 2 ** Math.ceil(Math.log2(entries.length));
  const byes = size - entries.length;
  const out: Match[] = [];
  let i = 0;
  for (; i < byes; i++)
    out.push({
      id: crypto.randomUUID(),
      round,
      a: entries[i].id,
      winner: entries[i].id,
      order: [entries[i].id],
      decision: "bye",
    });
  for (; i < entries.length; i += 2)
    out.push({
      id: crypto.randomUUID(),
      round,
      a: entries[i].id,
      b: entries[i + 1].id,
      order: shuffle([entries[i].id, entries[i + 1].id], random),
    });
  return out;
}
function current(s: RoomState) {
  return s.matches[s.matchIndex];
}
function startMatch(s: RoomState, now: number, random: () => number) {
  while (s.matches[s.matchIndex]?.winner) s.matchIndex++;
  if (s.matchIndex >= s.matches.length) {
    const lastRound = Math.max(...s.matches.map((m) => m.round));
    const winners = s.matches
      .filter((m) => m.round === lastRound)
      .map((m) => s.entries.find((e) => e.id === m.winner)!);
    if (winners.length === 1) {
      s.champion = winners[0].id;
      s.phase = "complete";
      s.round = undefined;
      return;
    }
    s.matches.push(...bracketRound(winners, lastRound + 1, random));
    while (s.matches[s.matchIndex]?.winner) s.matchIndex++;
  }
  s.matchClip = 0;
  s.votes = {};
  s.matchWatched = {};
  s.voteAttempt = 0;
  delete s.voteDeadline;
  const e = s.entries.find((e) => e.id === current(s).order[0])!;
  prepare(s, e.video, now);
}
function completePlayback(s: RoomState, now: number) {
  if (s.settings.mode === "browse") s.phase = "rating";
  else if (s.matchClip === 0) s.phase = "results";
  else {
    s.phase = "voting";
    s.voteDeadline = now + 20000;
  }
}
function resolveVote(s: RoomState, now: number, random: () => number) {
  const m = current(s);
  const counts = [m.a, m.b!].map(
    (id) => Object.values(s.votes).filter((v) => v === id).length,
  );
  if (counts[0] + counts[1] === 0) {
    s.phase = "paused";
    s.notice = "No votes received. The host can reopen voting.";
    delete s.voteDeadline;
    return;
  }
  if (counts[0] === counts[1] && s.voteAttempt === 0) {
    s.voteAttempt = 1;
    s.votes = {};
    s.voteDeadline = now + 10000;
    s.notice = "It’s a tie! Vote again.";
    return;
  }
  m.winner =
    counts[0] === counts[1]
      ? shuffle([m.a, m.b!], random)[0]
      : counts[0] > counts[1]
        ? m.a
        : m.b;
  m.decision = counts[0] === counts[1] ? "random" : "votes";
  s.notice =
    m.decision === "random"
      ? "Still tied — winner chosen by random draw."
      : "Votes counted.";
  delete s.voteDeadline;
  s.phase = "results";
  s.round = undefined;
}
// A room everyone has left closes after this long, rather than lingering for a day.
export const EMPTY_ROOM_CLOSES_AFTER = 2 * 3600000;
// The last moment anyone was in the room, or undefined while someone still is.
export function emptySince(s: RoomState) {
  if (s.members.some((m) => m.connected)) return undefined;
  return Math.max(s.lastActive, ...s.members.map((m) => m.disconnectedAt || 0));
}
export function tick(s: RoomState, now = Date.now(), random = Math.random) {
  if (s.closed) return;
  if (now - s.lastActive > 86400000) {
    s.closed = true;
    s.notice = "This room expired after 24 hours of inactivity.";
    return;
  }
  const empty = emptySince(s);
  if (empty !== undefined && now - empty >= EMPTY_ROOM_CLOSES_AFTER) {
    s.closed = true;
    s.notice = "This room closed after everyone left.";
    return;
  }
  if (s.phase === "countdown" && s.round?.startedAt && now >= s.round.startedAt)
    s.phase = "playing";
  if (s.phase === "voting" && s.voteDeadline && now >= s.voteDeadline)
    resolveVote(s, now, random);
  dropAbsent(s, now);
  const host = s.members.find((m) => m.id === s.host);
  if (
    host &&
    !host.connected &&
    host.disconnectedAt &&
    now - host.disconnectedAt >= 30000
  ) {
    const next = s.members
      .filter((m) => m.connected && !m.spectator)
      .sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (next) {
      s.host = next.id;
      s.notice = `${next.name} is now the host.`;
    }
  }
}
// People whose skip votes count: everyone connected who isn't spectating.
export function skipVoters(s: RoomState) {
  return s.members.filter((m) => m.connected && !m.spectator).map((m) => m.id);
}
// The skip list after this guest toggles their vote, and whether it carries.
function toggledSkips(s: RoomState, guest: string) {
  const r = s.round!;
  const skips = r.skips?.includes(guest)
    ? r.skips.filter((id) => id !== guest)
    : [...(r.skips || []), guest];
  const voters = skipVoters(s);
  return {
    skips,
    passes:
      skips.filter((id) => voters.includes(id)).length * 2 > voters.length,
  };
}
export function skipWouldPass(s: RoomState, guest: string) {
  return !!s.round && toggledSkips(s, guest).passes;
}
function changeChannel(
  s: RoomState,
  candidates: Video[],
  target: string | undefined,
  videoId: string | undefined,
  now: number,
  random: () => number,
) {
  const unseen = candidates.filter(
    (v) =>
      !s.seen.includes(v.id) &&
      (!target || target === "all" || v.bucket === Number(target)),
  );
  if (!unseen.length)
    throw new Error(
      "No unseen videos remain in this bucket. Choose another duration or replay.",
    );
  let diverse = unseen.filter((v) => !s.creators.slice(-3).includes(v.creator));
  if (!diverse.length) diverse = unseen;
  let choice: Video;
  if (videoId) {
    choice =
      diverse.find((v) => v.id === videoId) ||
      unseen.find((v) => v.id === videoId)!;
    if (!choice) throw new Error("That video is not available.");
  } else {
    if (s.settings.rule.kind === "max" && s.settings.rule.max === 30) {
      const buckets = [...new Set(diverse.map((v) => v.bucket))];
      const bucket = buckets[Math.floor(random() * buckets.length)];
      diverse = diverse.filter((v) => v.bucket === bucket);
    }
    if (random() < 0.2) {
      const min = Math.min(...diverse.map((v) => v.count || 0));
      diverse = diverse.filter((v) => (v.count || 0) === min);
    }
    choice = shuffle(diverse, random)[0];
  }
  s.seen.push(choice.id);
  s.creators.push(choice.creator);
  prepare(s, choice, now);
}
export function command(
  s: RoomState,
  guest: string,
  c: Command,
  pool: Video[],
  now = Date.now(),
  random = Math.random,
): void {
  if (s.closed) throw new Error("This room has expired.");
  const member = s.members.find((m) => m.id === guest);
  if (!member) throw new Error("Join the room first.");
  if (!c.id || c.id.length > 100) throw new Error("Invalid command.");
  if (s.commandIds.includes(c.id)) return;
  tick(s, now, random);
  const host = () => {
    if (s.host !== guest) throw new Error("Only the host can do that.");
  };
  const round = () => {
    if (!s.round || c.roundId !== s.round.id)
      throw new Error("That playback round has ended.");
    return s.round;
  };
  const requirePhase = (...phases: string[]) => {
    if (!phases.includes(s.phase))
      throw new Error("That action is unavailable in this phase.");
  };
  const candidates = pool.filter((v) => eligible(v, s.settings.rule));
  switch (c.type) {
    case "configure": {
      host();
      requirePhase("lobby", "draft");
      s.settings = validateSettings(c.settings);
      s.phase = "lobby";
      s.hands = {};
      s.picks = {};
      s.roster = [];
      break;
    }
    case "deal": {
      host();
      requirePhase("lobby", "draft");
      const players = active(s);
      if (players.length < 2)
        throw new Error("At least two players are needed.");
      s.roster = players.map((p) => p.id);
      s.hands = {};
      s.picks = {};
      if (s.settings.format === "hand") {
        if (candidates.length < players.length * 10)
          throw new Error(
            `Need ${players.length * 10} distinct videos; ${candidates.length} available. Broaden the length rule or reduce players.`,
          );
        const cards = shuffle(candidates, random);
        players.forEach(
          (p, i) => (s.hands[p.id] = cards.slice(i * 10, i * 10 + 10)),
        );
      }
      s.phase = "draft";
      break;
    }
    case "nominate": {
      requirePhase("draft");
      if (member.spectator) throw new Error("Spectators cannot nominate.");
      const v = (
        s.settings.format === "hand" ? s.hands[guest] : candidates
      )?.find((v) => v.id === c.videoId);
      if (!v)
        throw new Error(
          "Choose an eligible video from your hand or the catalogue.",
        );
      if (
        Object.entries(s.picks).some(([id, p]) => id !== guest && p.id === v.id)
      )
        throw new Error("That video is already reserved. Choose another.");
      s.picks[guest] = v;
      break;
    }
    case "replace": {
      requirePhase("draft");
      const hand = s.hands[guest];
      if (!hand) throw new Error("You have no hand.");
      const idx = hand.findIndex((v) => v.id === c.videoId);
      if (idx < 0) throw new Error("Candidate not found.");
      const used = new Set(
        Object.values(s.hands)
          .flat()
          .map((v) => v.id),
      );
      const replacement = shuffle(
        candidates.filter((v) => !used.has(v.id)),
        random,
      )[0];
      if (!replacement)
        throw new Error(
          "No undealt replacement remains. Ask the host to restart with adjusted settings.",
        );
      delete s.picks[guest];
      hand[idx] = replacement;
      break;
    }
    case "spectate": {
      host();
      requirePhase("lobby", "draft");
      const m = s.members.find((m) => m.id === c.memberId);
      if (!m || m.id === s.host) throw new Error("Choose another player.");
      m.spectator = true;
      delete s.hands[m.id];
      delete s.picks[m.id];
      s.roster = s.roster.filter((id) => id !== m.id);
      break;
    }
    case "restart": {
      host();
      s.phase = "lobby";
      s.hands = {};
      s.picks = {};
      s.matches = [];
      s.entries = [];
      s.round = undefined;
      s.champion = undefined;
      s.roster = [];
      s.votes = {};
      delete s.voteDeadline;
      s.members.forEach((m) => (m.spectator = false));
      break;
    }
    case "lock": {
      host();
      requirePhase("draft");
      const players = active(s);
      if (players.length < 2 || players.some((p) => !s.picks[p.id]))
        throw new Error("Every entrant must confirm a pick.");
      s.entries = shuffle(
        players.map((p) => ({
          id: crypto.randomUUID(),
          owner: p.id,
          video: s.picks[p.id],
        })),
        random,
      );
      s.matches = bracketRound(s.entries, 1, random);
      s.matchIndex = 0;
      startMatch(s, now, random);
      break;
    }
    case "next": {
      host();
      if (s.settings.mode !== "browse")
        throw new Error("Use tournament progression.");
      // Like a real remote: the host can change channel mid-clip, not just after it.
      requirePhase(
        "lobby",
        "ready",
        "countdown",
        "playing",
        "rating",
        "results",
        "paused",
      );
      changeChannel(s, candidates, c.target, c.videoId, now, random);
      s.lastTarget = c.target;
      break;
    }
    case "skip": {
      if (s.settings.mode !== "browse")
        throw new Error("Tournament clips are decided by votes.");
      requirePhase(
        "ready",
        "countdown",
        "playing",
        "rating",
        "results",
        "paused",
      );
      const r = round();
      if (member.spectator) throw new Error("Spectators cannot vote to skip.");
      // Pressing again takes the vote back.
      const vote = toggledSkips(s, guest);
      r.skips = vote.skips;
      if (vote.passes) {
        changeChannel(s, candidates, s.lastTarget, undefined, now, random);
        s.notice = "The room voted to skip.";
      }
      break;
    }
    case "replay": {
      host();
      if (!s.round) throw new Error("There is no clip to replay.");
      delete s.voteDeadline;
      prepare(s, s.round.video, now, s.round.retries + 1);
      break;
    }
    case "ready": {
      requirePhase("ready");
      const r = round();
      if (r.expected.includes(guest) && !r.ready.includes(guest))
        r.ready.push(guest);
      startIfReady(s, now);
      break;
    }
    case "start": {
      host();
      const r = round();
      // The last viewer to ready up usually starts the countdown already.
      if (s.phase === "countdown") break;
      requirePhase("ready");
      if (!r.expected.length || r.expected.some((id) => !r.ready.includes(id)))
        throw new Error(
          "Wait for players to ready up, or continue without those who are unavailable.",
        );
      r.startedAt = now + 3000;
      s.phase = "countdown";
      break;
    }
    case "ended": {
      // Round first: progress for a clip the host already skipped is stale, not misplaced.
      const r = round();
      requirePhase("playing", "countdown");
      if (
        !r.startedAt ||
        now < r.startedAt + votingTime(r.video.duration) * 1000
      )
        throw new Error("Playback has not reached voting time yet.");
      if (!r.expected.includes(guest))
        throw new Error("You are not a viewer in this playback round.");
      if (r.expected.includes(guest) && !r.ended.includes(guest))
        r.ended.push(guest);
      if (s.settings.mode === "tournament") {
        s.matchWatched[guest] ??= [];
        const entry = current(s).order[s.matchClip];
        if (!s.matchWatched[guest].includes(entry))
          s.matchWatched[guest].push(entry);
      }
      if (r.expected.every((id) => r.ended.includes(id)))
        completePlayback(s, now);
      break;
    }
    case "failed": {
      const r = round();
      if (!r.failed.includes(guest)) r.failed.push(guest);
      s.notice =
        "Playback failed for a viewer. Replay or continue without them.";
      if (s.settings.mode === "tournament" && r.retries >= 1) {
        s.phase = "paused";
        delete s.voteDeadline;
      }
      break;
    }
    case "continueWithout": {
      host();
      const r = round();
      r.expected = r.expected.filter((id) =>
        s.phase === "ready" ? r.ready.includes(id) : r.ended.includes(id),
      );
      if (!r.expected.length)
        throw new Error("At least one viewer must complete playback.");
      if (s.phase === "ready") startIfReady(s, now);
      if (s.phase === "playing" || s.phase === "paused")
        completePlayback(s, now);
      break;
    }
    case "rate": {
      requirePhase("playing", "rating", "results");
      const r = round();
      if (
        s.settings.mode !== "browse" ||
        !r.ended.includes(guest) ||
        !Number.isInteger(c.score) ||
        c.score! < 1 ||
        c.score! > 5
      )
        throw new Error("Watch until voting opens, then rate from 1 to 5.");
      s.ratings[r.video.id] ??= {};
      s.ratings[r.video.id][guest] = c.score!;
      s.outbox.push({
        id: c.id,
        guestId: guest,
        videoId: r.video.id,
        score: c.score!,
        sessionId: s.id,
        at: now,
      });
      if (r.expected.every((id) => s.ratings[r.video.id][id]))
        s.phase = "results";
      break;
    }
    case "vote": {
      requirePhase("voting");
      const m = current(s);
      if (
        c.matchId !== m.id ||
        !s.roster.includes(guest) ||
        ![m.a, m.b!].every((id) => s.matchWatched[guest]?.includes(id)) ||
        ![m.a, m.b].includes(c.choice)
      )
        throw new Error("Finish both contenders before voting in this match.");
      s.votes[guest] = c.choice!;
      if (s.roster.every((id) => s.votes[id])) resolveVote(s, now, random);
      break;
    }
    case "reopenVote": {
      host();
      requirePhase("paused");
      if (!current(s) || !s.round || s.matchClip !== 1)
        throw new Error("Replay the failed contender first.");
      s.votes = {};
      s.phase = "voting";
      s.voteDeadline = now + 20000;
      break;
    }
    case "advance": {
      host();
      requirePhase("results");
      if (s.settings.mode !== "tournament")
        throw new Error("Choose next channel.");
      if (current(s).winner) {
        s.matchIndex++;
        startMatch(s, now, random);
      } else {
        s.matchClip = 1;
        prepare(
          s,
          s.entries.find((e) => e.id === current(s).order[1])!.video,
          now,
        );
      }
      break;
    }
    default:
      throw new Error("Unknown room action.");
  }
  s.commandIds.push(c.id);
  s.commandIds = s.commandIds.slice(-256);
  s.lastActive = now;
  s.version++;
}
export function roomView(s: RoomState, id: string): RoomView {
  const {
    hands,
    picks,
    votes,
    outbox,
    commandIds,
    ratings,
    entries,
    ...publicState
  } = s;
  const reveal = s.phase === "complete";
  const privateVideo = (v: Video) => {
    const { average, count, score, sessions, ...card } = v;
    return card;
  };
  return {
    ...publicState,
    entries: s.matches.length
      ? entries.map((e) => ({
          id: e.id,
          video: e.video,
          ...(reveal ? { owner: e.owner } : {}),
        }))
      : [],
    hand: (hands[id] || []).map(privateVideo),
    pick: picks[id] ? privateVideo(picks[id]) : undefined,
    picked: Object.keys(picks),
    vote: votes[id],
    voteCount: Object.keys(votes).length,
    myRating: s.round ? ratings[s.round.video.id]?.[id] : undefined,
    results: Object.entries(ratings).map(([videoId, r]) => ({
      videoId,
      average:
        Object.values(r).reduce((a, b) => a + b, 0) / Object.keys(r).length,
      count: Object.keys(r).length,
    })),
  };
}
