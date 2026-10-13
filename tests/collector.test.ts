import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHmac } from "node:crypto";
import { describe, it, expect } from "vitest";

function harness() {
  const properties = new Map<string, string>([
    ["API_BASE", "https://collector.test"],
    ["COLLECTOR_SECRET", "test-only-secret"],
  ]);
  const posts: { path: string; data: any; headers: any }[] = [];
  let failImport = false,
    expansionPaused = false,
    locked = false,
    releases = 0,
    searches = 0,
    reads = 0,
    plan: any = {
      visits: ["PLdefault0000000001"],
      query: "youtube haiku",
      missing: 10,
    };
  const p = {
    getProperty: (k: string) => properties.get(k) || null,
    setProperty: (k: string, v: string) => {
      if (Buffer.byteLength(v) > 9000) throw new Error("Property too large");
      properties.set(k, v);
    },
    deleteProperty: (k: string) => properties.delete(k),
  };
  const context: any = vm.createContext({
    Date,
    JSON,
    console: { error: () => {} },
    PropertiesService: { getScriptProperties: () => p },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => !locked,
        releaseLock: () => {
          releases++;
        },
      }),
    },
    Utilities: {
      Charset: { UTF_8: "UTF-8" },
      sleep: () => {},
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (s: string, key: string) => [
        ...createHmac("sha256", key).update(s).digest(),
      ],
      base64Encode: (s: string) => Buffer.from(s).toString("base64"),
      base64Decode: (s: string) => [...Buffer.from(s, "base64")],
      newBlob: (b: number[] | string) => ({
        getDataAsString: () => Buffer.from(b).toString("utf8"),
        getBytes: () => [...Buffer.from(b)],
      }),
    },
    UrlFetchApp: {
      fetch: (url: string, options: any) => {
        const path = new URL(url).pathname;
        if (path === "/api/catalogue")
          return {
            getResponseCode: () => 200,
            getContentText: () => JSON.stringify({ total: 0, videos: [] }),
          };
        const body = Buffer.from(options.payload).toString("utf8");
        const data = JSON.parse(body);
        expect(options.contentType).toBe("application/json; charset=utf-8");
        expect(options.headers["X-Signature"]).toBe(
          createHmac("sha256", "test-only-secret")
            .update(options.headers["X-Timestamp"] + "." + path + "." + body)
            .digest("hex"),
        );
        posts.push({ path, data, headers: options.headers });
        if (failImport && path.endsWith("/import"))
          throw new Error("Temporary network failure");
        const response = path.endsWith("/refresh")
          ? { ids: [], expansionPaused }
          : path.endsWith("/import")
            ? { accepted: data.items.length }
            : path.endsWith("/plan")
              ? plan
              : path.endsWith("/progress")
                ? data.discovered
                  ? { added: data.discovered.length }
                  : { status: "active" }
                : { ok: true };
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify(response),
        };
      },
    },
    YouTube: {
      Search: {
        list: (_part: string, params: any) => {
          expect(params.type).toBe("playlist");
          expect(params.videoDuration).toBeUndefined();
          searches++;
          return {
            items: [
              {
                id: { playlistId: "PLrelated0123456789" },
                snippet: { title: "YouTube Haiku" },
              },
              {
                id: { playlistId: "PLrelated0123456789" },
                snippet: { title: "YouTube Haiku" },
              },
            ],
          };
        },
      },
      PlaylistItems: {
        list: () => ({
          items: [
            { contentDetails: { videoId: "abcdefghijk" } },
            { contentDetails: { videoId: "abcdefghijk" } },
          ],
        }),
      },
      Videos: {
        list: () => {
          reads++;
          return {
            items: [
              {
                id: "abcdefghijk",
                snippet: {
                  title: "Funny",
                  channelTitle: "Creator",
                  liveBroadcastContent: "none",
                },
                contentDetails: { duration: "PT2S" },
                status: { privacyStatus: "public", embeddable: true },
              },
            ],
          };
        },
      },
    },
  });
  vm.runInContext(
    readFileSync(new URL("../collector/Collector.gs", import.meta.url), "utf8"),
    context,
  );
  return {
    context,
    properties,
    posts,
    setFailure: (v: boolean) => {
      failImport = v;
    },
    setCap: () => {
      expansionPaused = true;
    },
    setLocked: () => {
      locked = true;
    },
    setPlan: (next: any) => {
      plan = next;
    },
    metrics: () => ({ searches, reads, releases }),
  };
}

describe("external collector budgets and checkpoints", () => {
  it("retries a passing YouTube server error instead of failing the run", () => {
    const h = harness();
    const original = h.context.YouTube.Videos.list;
    let calls = 0;
    h.context.YouTube.Videos.list = (...args: any[]) => {
      if (calls++ === 0)
        throw new Error(
          "API call to youtube.videos.list failed with error: Internal error encountered.",
        );
      return original(...args);
    };
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(true);
    expect(calls).toBeGreaterThan(1);
  });
  it("does not retry a quota error", () => {
    const h = harness();
    let calls = 0;
    h.context.YouTube.Videos.list = () => {
      calls++;
      throw new Error(
        "The request cannot be completed because you have exceeded your quota.",
      );
    };
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(false);
    expect(calls).toBe(1);
  });
  it("follows the Worker's plan in order and reports each page after its imports", () => {
    const h = harness();
    h.setPlan({
      visits: [
        "PLfirst000000000001",
        "PLsecond00000000001",
        "PLfirst000000000001",
      ],
      query: null,
      missing: 40,
    });
    const visited: string[] = [];
    h.context.YouTube.PlaylistItems.list = (_: string, params: any) => {
      visited.push(params.playlistId + "@" + (params.pageToken || "start"));
      return {
        nextPageToken: params.playlistId + "-next",
        items: [
          {
            contentDetails: {
              videoId: "v" + visited.length.toString().padStart(10, "0"),
            },
          },
        ],
      };
    };
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(true);
    expect(stats.missing).toBe(40);
    expect(visited).toEqual([
      "PLfirst000000000001@start",
      "PLsecond00000000001@start",
      "PLfirst000000000001@PLfirst000000000001-next",
    ]);
    const paths = h.posts.map((p) => p.path);
    // Each page: import, then progress; never progress before its import.
    expect(paths.indexOf("/api/collector/progress")).toBeGreaterThan(
      paths.indexOf("/api/collector/import"),
    );
    const progress = h.posts.filter((p) => p.path.endsWith("/progress"));
    expect(progress.map((p) => p.data.source)).toEqual([
      "PLfirst000000000001",
      "PLsecond00000000001",
      "PLfirst000000000001",
    ]);
    expect(progress[0].data).toMatchObject({
      inspected: 1,
      eligible: 1,
      accepted: 1,
      exhausted: false,
    });
  });
  it("requests popularity and channel in the same single videos call", () => {
    const h = harness();
    const calls: any[] = [];
    const list = h.context.YouTube.Videos.list;
    h.context.YouTube.Videos.list = (part: string, params: any) => {
      calls.push({ part, fields: params.fields });
      return list(part, params);
    };
    h.context.collectVideos();
    expect(calls).toHaveLength(1);
    expect(calls[0].part).toContain("statistics");
    expect(calls[0].fields).toContain("statistics(viewCount,likeCount)");
    expect(calls[0].fields).toContain("channelId");
  });
  it("reads no more pages than the plan allows and passes the run's page limit", () => {
    const h = harness();
    h.setPlan({
      visits: Array.from(
        { length: 12 },
        (_, i) => `PLsource${String(i).padStart(11, "0")}`,
      ),
      query: null,
      missing: 900,
    });
    const stats = h.context.collectVideos();
    expect(stats.playlistPages).toBe(12);
    expect(h.posts.find((p) => p.path.endsWith("/plan"))?.data.maxPages).toBe(
      h.context.C30.pagesPerRun,
    );
    h.posts.length = 0;
    h.context.collectForGaps();
    expect(h.posts.find((p) => p.path.endsWith("/plan"))?.data.maxPages).toBe(
      h.context.C30.gapPages,
    );
  });
  it("caps a manual review at 30 new eligible clips and preserves a partially consumed page", () => {
    const h = harness();
    const ids = Array.from(
      { length: 40 },
      (_, i) => `review${String(i).padStart(5, "0")}`,
    );
    h.context.YouTube.PlaylistItems.list = () => ({
      nextPageToken: "unconsumed-page",
      items: ids.map((id) => ({ contentDetails: { videoId: id } })),
    });
    h.context.YouTube.Videos.list = (_: string, params: any) => ({
      items: params.id.split(",").map((id: string) => ({
        id,
        snippet: {
          title: id,
          channelTitle: "Creator",
          liveBroadcastContent: "none",
        },
        contentDetails: { duration: "PT14S" },
        status: { privacyStatus: "public", embeddable: true },
      })),
    });
    const result = h.context.collectReviewVideos();
    expect(result.ok).toBe(true);
    expect(result.accepted).toBe(30);
    expect(new Set(result.reviewIds).size).toBe(30);
    expect(h.metrics().searches).toBe(0);
    expect(
      h.properties.get("page:" + h.context.C30.playlists[0]),
    ).toBeUndefined();
    expect(h.posts.filter((p) => p.path.endsWith("/import"))).toHaveLength(6);
  });
  it("omits already discoverable clips from a review batch", () => {
    const h = harness();
    const fetch = h.context.UrlFetchApp.fetch;
    h.context.UrlFetchApp.fetch = (url: string, options: any) =>
      new URL(url).pathname === "/api/catalogue"
        ? {
            getResponseCode: () => 200,
            getContentText: () =>
              JSON.stringify({ total: 1, videos: [{ id: "abcdefghijk" }] }),
          }
        : fetch(url, options);
    const result = h.context.collectReviewVideos();
    expect(result.ok).toBe(true);
    expect(result.reviewIds).toHaveLength(0);
    expect(h.posts.filter((p) => p.path.endsWith("/import"))).toHaveLength(0);
  });
  it("authenticates the transmitted UTF-8 bytes of multilingual video titles", () => {
    const h = harness();
    const data = { batchId: "unicode-post", items: [{ title: "猫 😂 café" }] };
    h.context.signedPost_("/api/collector/import", data);
    expect(h.posts[0].data).toEqual(data);
  });
  it("advances playlist pagination only after its candidates were acknowledged", () => {
    const h = harness();
    h.setPlan({ visits: ["PLplaylist000000001"], query: null, missing: 1 });
    h.properties.set("page:PLplaylist000000001", "old-page");
    h.context.YouTube.PlaylistItems.list = () => ({
      nextPageToken: "next-page",
      items: [{ contentDetails: { videoId: "abcdefghijk" } }],
    });
    h.setFailure(true);
    h.context.collectVideos();
    expect(h.properties.get("page:PLplaylist000000001")).toBe("old-page");
    expect(h.posts.some((p) => p.path.endsWith("/progress"))).toBe(false);
    h.setFailure(false);
    h.context.collectVideos();
    expect(h.properties.get("page:PLplaylist000000001")).toBe("next-page");
  });
  it("marks a finished playlist exhausted so it restarts from page one later", () => {
    const h = harness();
    h.setPlan({ visits: ["PLfinished000000001"], query: null, missing: 1 });
    h.properties.set("page:PLfinished000000001", "last-page");
    h.context.YouTube.PlaylistItems.list = () => ({
      items: [{ contentDetails: { videoId: "abcdefghijk" } }],
    });
    h.context.collectVideos();
    expect(h.properties.get("page:PLfinished000000001")).toBeUndefined();
    expect(
      h.posts.find((p) => p.path.endsWith("/progress"))?.data.exhausted,
    ).toBe(true);
  });
  it("signs imports, bounds requests, deduplicates candidates and records health", () => {
    const h = harness();
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(true);
    expect(stats.searches).toBe(1);
    expect(stats.inspected).toBe(1);
    expect(h.metrics()).toEqual({ searches: 1, reads: 1, releases: 1 });
    const post = h.posts.find((p) => p.path.endsWith("/import"))!;
    expect(post.data.items).toHaveLength(1);
    expect(post.headers["X-Signature"]).toBe(
      createHmac("sha256", "test-only-secret")
        .update(
          post.headers["X-Timestamp"] +
            "." +
            post.path +
            "." +
            JSON.stringify(post.data),
        )
        .digest("hex"),
    );
    expect(h.posts.at(-1)?.path).toBe("/api/collector/health");
  });
  it("preserves a failed exact batch and retries before requesting new work", () => {
    const h = harness();
    h.setFailure(true);
    expect(h.context.collectVideos().ok).toBe(false);
    const pending = h.context.readPending_();
    expect(pending.batchId).toBeTruthy();
    h.setFailure(false);
    h.posts.length = 0;
    expect(h.context.collectVideos().ok).toBe(true);
    expect(h.posts[0].data.batchId).toBe(pending.batchId);
    expect(h.posts[0].path).toBe("/api/collector/import");
    expect(h.context.readPending_()).toBeNull();
  });
  it("stores multilingual batches without exceeding Apps Script value limits", () => {
    const h = harness();
    const data = {
      batchId: "unicode",
      items: Array.from({ length: 10 }, () => ({ title: "猫".repeat(1000) })),
    };
    h.context.savePending_(data);
    expect(h.context.readPending_()).toEqual(data);
    expect(Number(h.properties.get("pendingParts"))).toBeGreaterThan(1);
    for (const [k, v] of h.properties)
      if (k.startsWith("pendingPart:"))
        expect(Buffer.byteLength(v)).toBeLessThanOrEqual(8000);
    h.context.clearPending_();
    expect(h.context.readPending_()).toBeNull();
  });
  it("stops discovery at the catalogue cap but still checks refresh and reports success", () => {
    const h = harness();
    h.setCap();
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(true);
    expect(stats.expansionPaused).toBe(true);
    expect(h.metrics().searches).toBe(0);
    expect(h.posts.map((p) => p.path)).toEqual([
      "/api/collector/refresh",
      "/api/collector/health",
    ]);
  });
  it("stops at the daily search budget without a provider call and releases its lock", () => {
    const h = harness();
    h.properties.set(
      "budget:search",
      JSON.stringify({ day: new Date().toISOString().slice(0, 10), count: 20 }),
    );
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(true);
    expect(stats.searchBudgetReached).toBe(true);
    expect(h.metrics().searches).toBe(0);
    expect(h.metrics().releases).toBe(1);
  });
  it("stops reading pages at the daily read budget and keeps acknowledged work", () => {
    const h = harness();
    h.setPlan({
      visits: ["PLsource00000000001", "PLsource00000000002"],
      query: null,
      missing: 5,
    });
    h.properties.set(
      "budget:read",
      JSON.stringify({
        day: new Date().toISOString().slice(0, 10),
        count: 2000,
      }),
    );
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(false);
    expect(stats.error).toMatch(/read daily collection budget/);
    expect(h.metrics().reads).toBe(0);
    expect(h.metrics().releases).toBe(1);
  });
  it("keeps the review tool's playlists without resetting budgets, credentials or progress", () => {
    const h = harness();
    const quota = JSON.stringify({
      day: new Date().toISOString().slice(0, 10),
      count: 10,
    });
    h.properties.set("budget:search", quota);
    h.properties.set("playlistCursor", "3");
    h.context.configureCommunityDiscovery();
    expect(h.properties.get("DISCOVERY_PROFILE")).toBe("haiku-v1");
    expect(JSON.parse(h.properties.get("PLAYLIST_IDS")!)).toEqual([
      ...h.context.C30.playlists,
    ]);
    expect(h.properties.get("playlistCursor")).toBe("3");
    expect(h.properties.get("budget:search")).toBe(quota);
    expect(h.properties.get("COLLECTOR_SECRET")).toBe("test-only-secret");
  });
  it("does no work when another execution holds the lock", () => {
    const h = harness();
    h.setLocked();
    h.context.collectVideos();
    expect(h.posts).toEqual([]);
  });
  it("skips long discovery videos before upload but sends them on refresh to revoke eligibility", () => {
    const h = harness();
    const small = {
      id: "abcdefghijk",
      snippet: { title: "car doggo", liveBroadcastContent: "none" },
      contentDetails: { duration: "PT10S" },
      status: { privacyStatus: "public", embeddable: true },
    };
    const long = {
      ...small,
      id: "longclip001",
      contentDetails: { duration: "PT31S" },
    };
    h.context.YouTube.Videos.list = () => ({ items: [small, long] });
    const stats = { filtered: 0 };
    const page = { eligible: 0 };
    h.context.inspect_(
      [small.id, long.id],
      "playlist:haiku-v1:PLtest1234567890",
      "new",
      Date.now() + 10000,
      stats,
      page,
    );
    expect(h.posts[0].data.items.map((v: any) => v.id)).toEqual([small.id]);
    expect(stats.filtered).toBe(1);
    expect(page.eligible).toBe(1);
    h.posts.length = 0;
    h.context.inspect_(
      [small.id, long.id],
      "refresh",
      "refresh",
      Date.now() + 10000,
    );
    expect(h.posts[0].data.items.map((v: any) => v.id)).toEqual([
      small.id,
      long.id,
    ]);
  });
  for (const [duration, allowed] of [
    ["PT1S", true],
    ["PT30S", true],
    ["PT30.1S", false],
    ["PT0.5S", false],
    ["PT1M", false],
  ] as const)
    it(`filters complete duration ${duration} before importing (${allowed})`, () => {
      const h = harness();
      expect(
        !!h.context.candidateEligible_({
          snippet: { liveBroadcastContent: "none" },
          contentDetails: { duration },
          status: { privacyStatus: "public", embeddable: true },
        }),
      ).toBe(allowed);
    });
  it("searches with the plan's query and reports only valid playlists for probation", () => {
    const h = harness();
    h.setPlan({ visits: [], query: "perfectly cut screams", missing: 70 });
    let q = "";
    h.context.YouTube.Search.list = (_: string, params: any) => {
      q = params.q;
      return {
        items: [
          {
            id: { playlistId: "PLnewplaylist000001" },
            snippet: { title: "Screams" },
          },
          {
            id: { channelId: "UCnotaplaylist" },
            snippet: { title: "Channel" },
          },
          { id: { playlistId: "bad id" }, snippet: { title: "Broken" } },
        ],
      };
    };
    const stats = h.context.collectVideos();
    expect(q).toBe("perfectly cut screams");
    expect(stats.discovered).toBe(1);
    const report = h.posts.find((p) => p.data.discovered)!;
    expect(report.data.discovered).toEqual([
      { id: "PLnewplaylist000001", title: "Screams" },
    ]);
  });
  it("skips the search when the plan has no query", () => {
    const h = harness();
    h.setPlan({ visits: ["PLdefault0000000001"], query: null, missing: 0 });
    const stats = h.context.collectVideos();
    expect(stats.searches).toBe(0);
    expect(h.metrics().searches).toBe(0);
  });
  it("reports a vanished playlist and keeps reading the rest of the plan", () => {
    const h = harness();
    h.setPlan({
      visits: ["PLmissing12345678", "PLdefault0000000001"],
      query: null,
      missing: 3,
    });
    h.context.YouTube.PlaylistItems.list = (_part: string, p: any) => {
      if (p.playlistId === "PLmissing12345678")
        throw Error("The playlist cannot be found.");
      return { items: [{ contentDetails: { videoId: "abcdefghijk" } }] };
    };
    const stats = h.context.collectVideos();
    expect(stats.ok).toBe(true);
    expect(stats.unavailablePlaylists).toEqual(["PLmissing12345678"]);
    expect(stats.playlistPages).toBe(1);
    expect(h.posts.find((p) => p.data.unavailable)?.data.source).toBe(
      "PLmissing12345678",
    );
  });
  it("checkpoints before uploads and leaves acknowledged batches intact at the deadline", () => {
    const h = harness();
    expect(() =>
      h.context.importItems_(
        [],
        ["abcdefghijk"],
        "automatic",
        "run",
        Date.now() - 1,
      ),
    ).toThrow(/Execution budget/);
    expect(h.posts).toEqual([]);
  });
});
