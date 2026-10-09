import { describe, it, expect } from "vitest";
import {
  BUCKETS,
  DEFAULT_QUALITY,
  RULES,
  bandFor,
  calibrate,
  deficits,
  passesQuality,
  plan,
  priority,
  queryFor,
  review,
  uploadsFor,
  type SourceRow,
} from "../shared/collection";

const NOW = 1_800_000_000_000,
  DAY = 86400000;
const source = (id: string, extra: Partial<SourceRow> = {}): SourceRow => ({
  id,
  origin: "search",
  status: "active",
  pages: 0,
  inspected: 0,
  eligible: 0,
  accepted: 0,
  last_visit: NOW,
  exhausted_at: 0,
  ...extra,
});
// A histogram with all of a source's clips at the given lengths.
const hist = (...lengths: number[]) => {
  const h = Array(BUCKETS).fill(0);
  for (const l of lengths) h[l - 1] += 10;
  return h;
};

describe("coverage deficits", () => {
  it("counts the clips each length still needs, never negative", () => {
    const counts = Array(BUCKETS).fill(80);
    counts[0] = 1;
    counts[29] = 120;
    const gaps = deficits(counts, 80);
    expect(gaps[0]).toBe(79);
    expect(gaps[29]).toBe(0);
    expect(gaps.reduce((a, b) => a + b, 0)).toBe(79);
  });
  it("aims the playlist search at the band furthest behind", () => {
    const gaps = Array(BUCKETS).fill(0);
    gaps[25] = 70;
    gaps[26] = 70;
    expect(bandFor(gaps)).toBe("long");
    gaps[0] = 79;
    gaps[1] = 77;
    expect(bandFor(gaps)).toBe("short");
    expect(queryFor(Array(BUCKETS).fill(0), 3)).toBeNull();
  });
});

describe("work plan", () => {
  const longGaps = deficits(
    Array.from({ length: BUCKETS }, (_, i) => (i >= 23 ? 10 : 80)),
    80,
  );
  it("prefers sources whose clips fill the missing lengths", () => {
    const shortly = source("PLshort00000000001", {
        inspected: 100,
        accepted: 40,
      }),
      longly = source("PLlong000000000001", { inspected: 100, accepted: 40 });
    const hists = new Map([
      [shortly.id, hist(3, 4)],
      [longly.id, hist(25, 27)],
    ]);
    expect(
      priority(longly, hists.get(longly.id), longGaps, 80),
    ).toBeGreaterThan(priority(shortly, hists.get(shortly.id), longGaps, 80));
    const visits = plan([shortly, longly], hists, longGaps, 80, 2, NOW);
    expect(visits[0]).toBe(longly.id);
  });
  it("trusts a long track record over a handful of clips with the same profile", () => {
    const few = source("PLfew0000000000001"),
      many = source("PLmany000000000001");
    const small = Array(BUCKETS).fill(0),
      large = Array(BUCKETS).fill(0);
    small[25] = 3;
    large[25] = 300;
    expect(priority(many, large, longGaps, 80)).toBeGreaterThan(
      priority(few, small, longGaps, 80),
    );
  });
  it("limits trial sources to one exploration page per run", () => {
    const trials = Array.from({ length: 5 }, (_, i) =>
      source(`PLtrial${String(i).padStart(11, "0")}`, {
        status: "probation",
        last_visit: NOW - i * DAY,
      }),
    );
    const vetted = source("PLvetted0000000001");
    const visits = plan([...trials, vetted], new Map(), longGaps, 80, 12, NOW);
    expect(visits.filter((v) => v.startsWith("PLtrial"))).toEqual([
      trials[4].id,
    ]);
    expect(visits.filter((v) => v === vetted.id)).toHaveLength(
      RULES.pagesPerSource,
    );
  });
  it("gives an unexplored source a fair start against proven ones", () => {
    const proven = source("PLproven0000000001", {
        inspected: 300,
        accepted: 150,
      }),
      fresh = source("PLfresh00000000001");
    const hists = new Map([[proven.id, hist(10)]]);
    // Proven clips sit at an already-covered length; the fresh source is unknown.
    const midCovered = deficits(
      Array.from({ length: BUCKETS }, (_, i) => (i === 9 ? 80 : 40)),
      80,
    );
    expect(plan([proven, fresh], hists, midCovered, 80, 1, NOW)).toEqual([
      fresh.id,
    ]);
  });
  it("discounts sources whose candidates rarely make it in", () => {
    const rich = source("PLrich000000000001", {
        inspected: 200,
        accepted: 100,
      }),
      poor = source("PLpoor000000000001", { inspected: 200, accepted: 4 });
    const hists = new Map([
      [rich.id, hist(25)],
      [poor.id, hist(25)],
    ]);
    expect(plan([poor, rich], hists, longGaps, 80, 1, NOW)).toEqual([rich.id]);
  });
  it("keeps every seed moving daily, explores one trial, then ranks the rest", () => {
    const seed = source("PLseed000000000001", {
        origin: "seed",
        last_visit: NOW - 2 * DAY,
      }),
      trial = source("PLtrial00000000001", { status: "probation" }),
      best = source("PLbest000000000001", { inspected: 100, accepted: 90 });
    const hists = new Map([[best.id, hist(26)]]);
    const visits = plan([best, trial, seed], hists, longGaps, 80, 6, NOW);
    expect(visits.slice(0, 2)).toEqual([seed.id, trial.id]);
    expect(visits.filter((v) => v === best.id)).toHaveLength(
      RULES.pagesPerSource,
    );
    expect(visits.length).toBeLessThanOrEqual(6);
  });
  it("never exceeds the page limit or reads retired or recently finished sources", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      source(`PLmany${String(i).padStart(12, "0")}`),
    );
    const retired = source("PLretired000000001", {
        status: "retired",
        origin: "seed",
        last_visit: 0,
      }),
      finished = source("PLfinished00000001", { exhausted_at: NOW - DAY }),
      due = source("PLdue0000000000001", { exhausted_at: NOW - 8 * DAY });
    const visits = plan(
      [...many, retired, finished, due],
      new Map(),
      longGaps,
      80,
      12,
      NOW,
    );
    expect(visits).toHaveLength(12);
    expect(visits).not.toContain(retired.id);
    expect(visits).not.toContain(finished.id);
    expect(plan([due], new Map(), longGaps, 80, 1, NOW)).toEqual([due.id]);
  });
  it("only does upkeep once every length is covered", () => {
    const full = Array(BUCKETS).fill(0);
    const seed = source("PLseed000000000001", {
        origin: "seed",
        last_visit: 0,
      }),
      other = source("PLother00000000001");
    expect(plan([seed, other], new Map(), full, 80, 12, NOW)).toEqual([
      seed.id,
    ]);
  });
});

describe("quality gates", () => {
  it("requires the popularity floor, ignoring hidden like counts", () => {
    const q = { minViews: 5000, minLikeRatio: 0.01 };
    expect(passesQuality(undefined, undefined, q)).toBe(false);
    expect(passesQuality(4999, 1000, q)).toBe(false);
    expect(passesQuality(10000, 50, q)).toBe(false);
    expect(passesQuality(10000, 100, q)).toBe(true);
    expect(passesQuality(10000, undefined, q)).toBe(true);
  });
  it("calibrates the floor to the 10th percentile of seed clips, within bounds", () => {
    expect(calibrate([])).toEqual(DEFAULT_QUALITY);
    const samples = Array.from({ length: 200 }, (_, i) => ({
      views: (i + 1) * 1000,
      likes: (i + 1) * 30,
    }));
    const q = calibrate(samples);
    expect(q.minViews).toBe(21000);
    expect(q.minLikeRatio).toBeCloseTo(0.03);
    const huge = calibrate(
      samples.map((s) => ({ views: s.views * 1000, likes: null })),
    );
    expect(huge.minViews).toBe(100000);
    expect(huge.minLikeRatio).toBe(DEFAULT_QUALITY.minLikeRatio);
  });
});

describe("source promotion and retirement", () => {
  it("promotes a trial source that fills well", () => {
    expect(
      review(
        source("PLtrial00000000001", {
          status: "probation",
          pages: 2,
          inspected: 60,
          accepted: 12,
        }),
      ),
    ).toEqual({ status: "active", reason: "promoted" });
  });
  it("keeps a trial source on probation until there's enough evidence", () => {
    expect(
      review(
        source("PLtrial00000000001", {
          status: "probation",
          pages: 1,
          inspected: 20,
          accepted: 10,
        }),
      ),
    ).toBeNull();
  });
  it("retires a source that keeps yielding almost nothing", () => {
    expect(
      review(
        source("PLdud0000000000001", {
          pages: 3,
          inspected: 150,
          accepted: 2,
        }),
      ),
    ).toEqual({ status: "retired", reason: "low-yield" });
  });
  it("never auto-retires a trusted seed for low yield", () => {
    expect(
      review(
        source("UUPdaxSov0mgwh77JvjQO2jQ", {
          origin: "seed",
          pages: 10,
          inspected: 500,
          accepted: 0,
        }),
      ),
    ).toBeNull();
  });
  it("turns a channel into its uploads playlist", () => {
    expect(uploadsFor("UCjWsE9cjRu5gImk99yFhwVg")).toBe(
      "UUjWsE9cjRu5gImk99yFhwVg",
    );
    expect(uploadsFor("not-a-channel")).toBeNull();
  });
});
