import { describe, it, expect } from "vitest";
import {
  command,
  EMPTY_ROOM_CLOSES_AFTER,
  join,
  newRoom,
  nextWake,
  roomView,
  tick,
} from "../shared/game";
import {
  DEFAULT_SETTINGS,
  eligible,
  fromYouTube,
  parseDuration,
  rank,
  youtubeId,
  votingTime,
  type RoomState,
  type Video,
} from "../shared/model";
const videos: Video[] = Array.from({ length: 200 }, (_, i) => ({
  id: `test${String(i).padStart(7, "0")}`,
  title: `Clip ${i}`,
  creator: `Creator ${i % 20}`,
  thumbnail: "",
  duration: (i % 30) + 1,
  bucket: (i % 30) + 1,
  language: "en",
  source: "test",
  validatedAt: Date.now(),
  score: 4,
  count: 100,
}));
function act(
  s: RoomState,
  guest: string,
  type: string,
  data: any = {},
  now = Date.now(),
) {
  command(
    s,
    guest,
    { id: crypto.randomUUID(), type, ...data },
    videos,
    now,
    () => 0.43,
  );
}
function setup(n = 2) {
  const s = newRoom("abcd1234", "p0", "Player 0", DEFAULT_SETTINGS);
  for (let i = 1; i < n; i++) join(s, `p${i}`, `Player ${i}`);
  return s;
}
function finish(s: RoomState) {
  let now = Date.now();
  for (const id of s.round!.expected)
    act(s, id, "ready", { roundId: s.round!.id }, now);
  act(s, s.host, "start", { roundId: s.round!.id }, now);
  now += 40000;
  tick(s, now);
  for (const id of [...s.round!.expected])
    act(s, id, "ended", { roundId: s.round!.id }, now);
}
describe("duration and URL rules", () => {
  it("distinguishes rounded buckets from maximum and range boundaries", () => {
    const v = { ...videos[0], duration: 10.4, bucket: 10 };
    expect(eligible(v, { kind: "exact", min: 10, max: 10 })).toBe(true);
    expect(eligible(v, { kind: "max", min: 1, max: 10 })).toBe(false);
    expect(
      eligible({ ...v, duration: 10 }, { kind: "range", min: 5, max: 10 }),
    ).toBe(true);
    expect(parseDuration("PT1M2.5S")).toBe(62.5);
    expect(Number.isNaN(parseDuration("bad"))).toBe(true);
  });
  it("normalizes supported links and rejects arbitrary hosts/protocols", () => {
    expect(youtubeId("https://youtu.be/abcdefghijk?t=20")).toBe("abcdefghijk");
    expect(youtubeId("https://www.youtube.com/shorts/abcdefghijk")).toBe(
      "abcdefghijk",
    );
    expect(youtubeId("https://youtube.com/watch?v=abcdefghijk")).toBe(
      "abcdefghijk",
    );
    for (const url of [
      "https://youtube.com.evil.test/watch?v=abcdefghijk",
      "javascript:alert(1)",
      "file:///abcdefghijk",
      "https://youtu.be/invalid",
    ])
      expect(() => youtubeId(url)).toThrow();
  });
  it("automatically accepts eligible metadata and rejects restrictions", () => {
    const item = {
      id: "abcdefghijk",
      snippet: {
        title: "Funny",
        channelTitle: "Creator",
        liveBroadcastContent: "none",
      },
      status: { privacyStatus: "public", embeddable: true },
      contentDetails: { duration: "PT5.5S" },
    };
    expect(fromYouTube(item, "automatic")?.bucket).toBe(6);
    expect(
      fromYouTube(
        { ...item, status: { ...item.status, madeForKids: true } },
        "automatic",
      ),
    ).toBeNull();
    expect(
      fromYouTube(
        { ...item, contentDetails: { duration: "PT31S" } },
        "automatic",
      ),
    ).toBeNull();
    expect(
      fromYouTube(
        { ...item, status: { ...item.status, embeddable: false } },
        "automatic",
      ),
    ).toBeNull();
  });
  it("uses a neutral prior rather than favouring a single perfect rating", () => {
    expect(rank(5, 1)).toBeLessThan(rank(400, 100));
  });
});
describe("private drafting", () => {
  it("keeps anonymous entry identifiers independent of participant identifiers", () => {
    const s = setup();
    act(s, "p0", "deal");
    for (const id of ["p0", "p1"])
      act(s, id, "nominate", { videoId: s.hands[id][0].id });
    act(s, "p0", "lock");
    const view = roomView(s, "p0");
    expect(
      view.entries.every(
        (e) => !e.owner && !s.members.some((m) => m.id === e.id),
      ),
    ).toBe(true);
  });
  it("gives explicit recovery when the replacement pool is exhausted", () => {
    const s = setup(16);
    command(
      s,
      "p0",
      { id: crypto.randomUUID(), type: "deal" },
      videos.slice(0, 160),
    );
    expect(() =>
      command(
        s,
        "p0",
        { id: crypto.randomUUID(), type: "replace", videoId: s.hands.p0[0].id },
        videos.slice(0, 160),
      ),
    ).toThrow(/restart with adjusted settings/);
  });
  it("deals ten unique candidates per player, with no overlap or score leak", () => {
    const s = setup(16);
    act(s, "p0", "deal");
    const ids = Object.values(s.hands)
      .flat()
      .map((v) => v.id);
    expect(ids).toHaveLength(160);
    expect(new Set(ids).size).toBe(160);
    const view = roomView(s, "p1");
    expect(view.hand).toHaveLength(10);
    expect(view).not.toHaveProperty("hands");
    expect(view).not.toHaveProperty("picks");
    expect(view.hand[0]).not.toHaveProperty("score");
    expect(view.entries).toEqual([]);
  });
  it("rejects insufficient capacity without ever sharing hands", () => {
    const s = setup(16);
    s.settings.rule = { kind: "exact", min: 1, max: 1 };
    expect(() => act(s, "p0", "deal")).toThrow(/Need 160/);
    expect(s.phase).toBe("lobby");
  });
  it("reserves favourite picks and releases a changed reservation", () => {
    const s = setup();
    s.settings.format = "favourite";
    act(s, "p0", "deal");
    act(s, "p0", "nominate", { videoId: videos[0].id });
    expect(() => act(s, "p1", "nominate", { videoId: videos[0].id })).toThrow(
      /reserved/,
    );
    act(s, "p0", "nominate", { videoId: videos[1].id });
    act(s, "p1", "nominate", { videoId: videos[0].id });
    expect(s.picks.p1.id).toBe(videos[0].id);
  });
  it("replaces a broken card with an undealt video", () => {
    const s = setup(16);
    act(s, "p0", "deal");
    const all = new Set(
      Object.values(s.hands)
        .flat()
        .map((v) => v.id),
    );
    act(s, "p0", "replace", { videoId: s.hands.p0[0].id });
    expect(all.has(s.hands.p0[0].id)).toBe(false);
    expect(
      new Set(
        Object.values(s.hands)
          .flat()
          .map((v) => v.id),
      ).size,
    ).toBe(160);
  });
  it("late arrivals spectate and only hosts can advance", () => {
    const s = setup();
    act(s, "p0", "deal");
    join(s, "late", "Late");
    expect(s.members.at(-1)?.spectator).toBe(true);
    expect(() => act(s, "p1", "lock")).toThrow(/host/);
  });
});
describe("brackets and voting", () => {
  for (let n = 2; n <= 16; n++)
    it(`finishes a ${n}-entrant tournament with ${n - 1} contested matches`, () => {
      const s = setup(n);
      act(s, "p0", "deal");
      for (let i = 0; i < n; i++)
        act(s, `p${i}`, "nominate", { videoId: s.hands[`p${i}`][0].id });
      act(s, "p0", "lock");
      let guard = 0;
      while (s.phase !== "complete" && guard++ < 100) {
        finish(s);
        act(s, "p0", "advance");
        finish(s);
        for (let i = 0; i < n; i++)
          act(s, `p${i}`, "vote", {
            matchId: s.matches[s.matchIndex].id,
            choice: s.matches[s.matchIndex].a,
          });
        act(s, "p0", "advance");
      }
      expect(s.phase).toBe("complete");
      expect(s.matches.filter((m) => m.b)).toHaveLength(n - 1);
      expect(s.champion).toBeTruthy();
      expect(roomView(s, "p0").entries.every((e) => e.owner)).toBe(true);
    });
  it("requires seeing both clips to vote", () => {
    const s = setup();
    act(s, "p0", "deal");
    for (const p of ["p0", "p1"])
      act(s, p, "nominate", { videoId: s.hands[p][0].id });
    act(s, "p0", "lock");
    finish(s);
    act(s, "p0", "advance");
    finish(s);
    s.matchWatched.p1 = [s.matches[0].b!];
    expect(() =>
      act(s, "p1", "vote", {
        matchId: s.matches[0].id,
        choice: s.matches[0].a,
      }),
    ).toThrow(/both contenders/);
  });
  it("handles tied revotes and zero-vote windows", () => {
    const s = setup();
    act(s, "p0", "deal");
    for (const p of ["p0", "p1"])
      act(s, p, "nominate", { videoId: s.hands[p][0].id });
    act(s, "p0", "lock");
    finish(s);
    act(s, "p0", "advance");
    finish(s);
    const m = s.matches[s.matchIndex];
    act(s, "p0", "vote", { matchId: m.id, choice: m.a });
    act(s, "p1", "vote", { matchId: m.id, choice: m.b });
    expect(s.voteAttempt).toBe(1);
    expect(s.votes).toEqual({});
    act(s, "p0", "vote", { matchId: m.id, choice: m.a });
    act(s, "p1", "vote", { matchId: m.id, choice: m.b });
    expect(m.decision).toBe("random");
    const z = setup();
    z.phase = "voting";
    z.matches = [{ id: "m", round: 1, a: "p0", b: "p1", order: ["p0", "p1"] }];
    z.voteDeadline = Date.now() - 1;
    tick(z);
    expect(z.phase).toBe("paused");
  });
});
describe("watchparty lifecycle", () => {
  it("lets the host change channel mid-clip and retires the old round", () => {
    const s = setup();
    s.settings.mode = "browse";
    act(s, "p0", "next", { videoId: videos[29].id });
    const now = Date.now(),
      old = s.round!.id;
    for (const id of ["p0", "p1"]) act(s, id, "ready", { roundId: old }, now);
    act(s, "p0", "start", { roundId: old }, now);
    tick(s, now + 4000);
    expect(s.phase).toBe("playing");
    expect(() => act(s, "p1", "next", {}, now + 4000)).toThrow(/host/);
    act(s, "p0", "next", {}, now + 4000);
    expect(s.phase).toBe("ready");
    expect(s.round!.id).not.toBe(old);
    expect(() => act(s, "p1", "ended", { roundId: old }, now + 40000)).toThrow(
      /ended/,
    );
  });
  it("prevents an early completion signal on a longer clip", () => {
    const s = setup();
    s.settings.mode = "browse";
    act(s, "p0", "next", { videoId: videos[29].id });
    const now = Date.now();
    for (const id of ["p0", "p1"])
      act(s, id, "ready", { roundId: s.round!.id }, now);
    act(s, "p0", "start", { roundId: s.round!.id }, now);
    expect(() =>
      act(s, "p0", "ended", { roundId: s.round!.id }, now + 7000),
    ).toThrow(/voting time/);
  });
  for (const [duration, threshold] of [
    [1, 1],
    [2, 2],
    [3, 1],
    [10, 8],
    [20, 10],
    [30, 15],
    [10.4, 8],
    [16, 8],
    [11, 8],
  ])
    it(`unlocks a ${duration}s clip at ${threshold}s without an end event`, () => {
      const s = setup();
      s.settings.mode = "browse";
      act(s, "p0", "next");
      s.round!.video = { ...s.round!.video, duration };
      const now = Date.now(),
        roundId = s.round!.id;
      for (const id of ["p0", "p1"]) act(s, id, "ready", { roundId }, now);
      act(s, "p0", "start", { roundId }, now);
      const unlock = s.round!.startedAt! + threshold * 1000;
      expect(() => act(s, "p0", "ended", { roundId }, unlock - 1)).toThrow(
        /voting time/,
      );
      act(s, "p0", "ended", { roundId }, unlock);
      act(s, "p0", "rate", { roundId, score: 4 }, unlock);
      expect(s.phase).toBe("playing"); // The buffered second viewer can still finish.
      expect(roomView(s, "p0").myRating).toBe(4);
      expect(() => act(s, "p1", "rate", { roundId, score: 5 }, unlock)).toThrow(
        /Watch until/,
      );
      act(s, "p1", "ended", { roundId }, unlock);
      expect(s.phase).toBe("rating");
      act(s, "p1", "rate", { roundId, score: 5 }, unlock);
      expect(s.phase).toBe("results");
    });
  it("opens tournament ballots after both outro thresholds and keeps them separate from ratings", () => {
    const s = setup();
    s.settings.format = "favourite";
    act(s, "p0", "deal");
    for (const [id, video] of [
      ["p0", videos[29]],
      ["p1", videos[9]],
    ] as const)
      act(s, id, "nominate", { videoId: video.id });
    act(s, "p0", "lock");
    let now = Date.now();
    for (let clip = 0; clip < 2; clip++) {
      const roundId = s.round!.id;
      for (const id of ["p0", "p1"]) act(s, id, "ready", { roundId }, now);
      act(s, "p0", "start", { roundId }, now);
      now = s.round!.startedAt! + votingTime(s.round!.video.duration) * 1000;
      for (const id of ["p0", "p1"]) act(s, id, "ended", { roundId }, now);
      if (!clip) act(s, "p0", "advance", {}, now);
    }
    expect(s.phase).toBe("voting");
    act(
      s,
      "p0",
      "vote",
      { matchId: s.matches[0].id, choice: s.matches[0].a },
      now,
    );
    expect(s.outbox).toEqual([]);
  });
  it("deduplicates commands and replaces ratings instead of multiplying them", () => {
    const s = setup();
    s.settings.mode = "browse";
    act(s, "p0", "next");
    finish(s);
    const id = crypto.randomUUID();
    const c = { id, type: "rate", roundId: s.round!.id, score: 5 };
    command(s, "p0", c, videos);
    command(s, "p0", c, videos);
    expect(s.outbox).toHaveLength(1);
    act(s, "p0", "rate", { roundId: s.round!.id, score: 2 });
    expect(s.ratings[s.round!.video.id].p0).toBe(2);
  });
  it("rejects stale rounds and disallows invisible ratings", () => {
    const s = setup();
    s.settings.mode = "browse";
    act(s, "p0", "next");
    expect(() =>
      act(s, "p0", "rate", { roundId: s.round!.id, score: 5 }),
    ).toThrow();
    expect(() => act(s, "p1", "ready", { roundId: "old" })).toThrow(/ended/);
  });
  it("transfers a disconnected host and expires inactive rooms", () => {
    const s = setup();
    s.members[0].connected = false;
    s.members[0].disconnectedAt = Date.now() - 31000;
    tick(s);
    expect(s.host).toBe("p1");
    tick(s, s.lastActive + 86400001);
    expect(s.closed).toBe(true);
  });
});
describe("watching together", () => {
  function browse(n = 3) {
    const s = setup(n);
    s.settings.mode = "browse";
    act(s, "p0", "next", { videoId: videos[19].id });
    return s;
  }
  it("counts down by itself once every viewer's player is ready", () => {
    const s = browse(),
      now = Date.now(),
      roundId = s.round!.id;
    act(s, "p1", "ready", { roundId }, now);
    act(s, "p2", "ready", { roundId }, now);
    expect(s.phase).toBe("ready");
    act(s, "p0", "ready", { roundId }, now + 500);
    expect(s.phase).toBe("countdown");
    expect(s.round!.startedAt).toBe(now + 3500);
    // A late host click is harmless.
    act(s, "p0", "start", { roundId }, now + 600);
    expect(s.round!.startedAt).toBe(now + 3500);
  });
  it("brings someone who joins while the clip loads into the same viewing", () => {
    const s = browse(2),
      roundId = s.round!.id;
    join(s, "p9", "Late");
    expect(s.round!.expected).toContain("p9");
    for (const id of ["p0", "p1"]) act(s, id, "ready", { roundId });
    expect(s.phase).toBe("ready");
    act(s, "p9", "ready", { roundId });
    expect(s.phase).toBe("countdown");
  });
  it("stops waiting for a viewer who has been disconnected for ten seconds", () => {
    const s = browse(),
      now = Date.now(),
      roundId = s.round!.id;
    act(s, "p0", "ready", { roundId }, now);
    act(s, "p1", "ready", { roundId }, now);
    const gone = s.members.find((m) => m.id === "p2")!;
    gone.connected = false;
    gone.disconnectedAt = now;
    tick(s, now + 9000);
    expect(s.phase).toBe("ready");
    tick(s, now + 10000);
    expect(s.round!.expected).toEqual(["p0", "p1"]);
    expect(s.phase).toBe("countdown");
    const end = s.round!.startedAt! + votingTime(20) * 1000;
    act(s, "p0", "ended", { roundId }, end);
    act(s, "p1", "ended", { roundId }, end);
    expect(s.phase).toBe("rating");
  });
  it("finishes a clip without a viewer who dropped out mid-playback", () => {
    const s = browse(),
      now = Date.now(),
      roundId = s.round!.id;
    for (const id of ["p0", "p1", "p2"]) act(s, id, "ready", { roundId }, now);
    const end = s.round!.startedAt! + votingTime(20) * 1000;
    act(s, "p0", "ended", { roundId }, end);
    act(s, "p1", "ended", { roundId }, end);
    const gone = s.members.find((m) => m.id === "p2")!;
    gone.connected = false;
    gone.disconnectedAt = end;
    tick(s, end + 10000);
    expect(s.phase).toBe("rating");
  });
});
describe("vote to skip", () => {
  function room(n: number) {
    const s = setup(n);
    s.settings.mode = "browse";
    act(s, "p0", "next", { target: "20" });
    return s;
  }
  it("changes channel once more than half of the room votes, keeping the host's length", () => {
    const s = room(4),
      first = s.round!.id;
    act(s, "p1", "skip", { roundId: first });
    act(s, "p2", "skip", { roundId: first });
    expect(s.round!.id).toBe(first); // two of four is not a majority
    expect(s.round!.skips).toEqual(["p1", "p2"]);
    act(s, "p3", "skip", { roundId: first });
    expect(s.round!.id).not.toBe(first);
    expect(s.round!.video.bucket).toBe(20);
    expect(s.round!.skips).toBeUndefined();
    expect(s.notice).toMatch(/voted to skip/);
  });
  it("lets a viewer take their vote back, and ignores disconnected people", () => {
    const s = room(3),
      first = s.round!.id;
    act(s, "p1", "skip", { roundId: first });
    act(s, "p1", "skip", { roundId: first });
    expect(s.round!.skips).toEqual([]);
    s.members.find((m) => m.id === "p2")!.connected = false;
    act(s, "p1", "skip", { roundId: first });
    expect(s.round!.id).toBe(first); // one of two connected viewers
    act(s, "p0", "skip", { roundId: first });
    expect(s.round!.id).not.toBe(first);
  });
  it("isn't available in tournaments", () => {
    const s = setup(2);
    s.settings.format = "favourite";
    act(s, "p0", "deal");
    act(s, "p0", "nominate", { videoId: videos[29].id });
    act(s, "p1", "nominate", { videoId: videos[9].id });
    act(s, "p0", "lock");
    expect(() => act(s, "p1", "skip", { roundId: s.round!.id })).toThrow(
      /decided by votes/,
    );
  });
});

describe("room alarms stay within the free tier", () => {
  it("never wakes for an overdue check it cannot act on, such as every viewer leaving mid-clip", () => {
    const s = setup(2);
    s.settings.mode = "browse";
    act(s, "p0", "next", { videoId: videos[19].id });
    const now = Date.now(),
      roundId = s.round!.id;
    for (const id of ["p0", "p1"]) act(s, id, "ready", { roundId }, now);
    tick(s, now + 4000);
    for (const m of s.members) {
      m.connected = false;
      m.disconnectedAt = now + 5000;
    }
    const later = now + 60000;
    tick(s, later); // nobody left to keep: nothing changes
    const wake = nextWake(s, later)!;
    // Next wake-up is the empty-room close, two hours on: no tight loop.
    expect(wake).toBe(now + 5000 + EMPTY_ROOM_CLOSES_AFTER + 1);
    tick(s, wake);
    expect(s.closed).toBe(true);
    expect(nextWake(s, wake)).toBeUndefined();
  });
  it("keeps a room open while anyone is still connected", () => {
    const s = setup(2);
    s.members[1].connected = false;
    s.members[1].disconnectedAt = s.lastActive;
    tick(s, s.lastActive + EMPTY_ROOM_CLOSES_AFTER + 1000);
    expect(s.closed).toBeFalsy();
  });
  it("wakes for real upcoming events, and backs off failed rating syncs", () => {
    const s = setup(2);
    s.settings.mode = "browse";
    act(s, "p0", "next", { videoId: videos[19].id });
    const now = Date.now(),
      roundId = s.round!.id;
    for (const id of ["p0", "p1"]) act(s, id, "ready", { roundId }, now);
    expect(nextWake(s, now)).toBe(s.round!.startedAt);
    s.outbox.push({
      id: "e",
      guestId: "p0",
      videoId: videos[19].id,
      score: 4,
      sessionId: s.id,
      at: now,
    });
    s.phase = "rating";
    expect(nextWake(s, now, 0)).toBe(now + 5000);
    expect(nextWake(s, now, 3)).toBe(now + 40000);
    expect(nextWake(s, now, 20)).toBe(now + 300000);
  });
});
