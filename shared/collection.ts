// Gap-targeted collection: decides which sources the collector reads next, which
// clips are good enough to import, and when sources earn or lose their place.
import type { SourceStatus } from "./discovery";

export const BUCKETS = 30;
const DAY = 86400000;
export const RULES = {
  probationCap: 40, // sources on trial at once
  pagesPerSource: 3, // consecutive pages one source may take in a run
  revisitAfterExhausted: 7 * DAY, // re-read a finished playlist from page 1 weekly
  seedDaily: DAY, // every seed source gets at least one page a day
  promoteInspected: 50,
  promoteRate: 0.15,
  retirePages: 3,
  retireRate: 0.05,
  clipMinRatings: 8,
  clipMinSessions: 3,
  clipRetireScore: 2.4,
  sourceMinRatings: 30,
  sourceRetireAverage: 2.3,
};

export type SourceRow = {
  id: string;
  origin: "seed" | "search" | "creator";
  status: SourceStatus;
  pages: number;
  inspected: number;
  eligible: number;
  accepted: number;
  last_visit: number;
  exhausted_at: number;
};

export function deficits(counts: number[], target: number) {
  return Array.from({ length: BUCKETS }, (_, i) =>
    Math.max(0, target - (counts[i] || 0)),
  );
}

// Playlist searches aimed at whichever length band is furthest behind.
export const QUERIES = {
  short: [
    "perfectly cut screams",
    "youtube haiku",
    "short reaction memes",
    "1 second memes",
    "vine boom memes",
  ],
  mid: [
    "youtube haiku",
    "instant regret clicking this playlist",
    "ancient memes",
    "internet classics",
    "unexpected short memes",
    "play it again sam",
  ],
  long: [
    "comedy shorts",
    "funny sketch shorts",
    "meme shorts",
    "comedy skits shorts",
    "youtube poop shorts",
  ],
};
export function bandFor(gaps: number[]) {
  const mean = (from: number, to: number) =>
    gaps.slice(from - 1, to).reduce((a, b) => a + b, 0) / (to - from + 1);
  const bands = [
    ["short", mean(1, 4)],
    ["mid", mean(5, 15)],
    ["long", mean(16, 30)],
  ] as const;
  return [...bands].sort((a, b) => b[1] - a[1])[0][0];
}
export function queryFor(gaps: number[], rotation: number) {
  if (!gaps.some((g) => g > 0)) return null;
  const set = QUERIES[bandFor(gaps)];
  return set[rotation % set.length];
}

// Expected gap-filling value of one page from a source: how well its past clips match
// the missing lengths, times how often its candidates make it in. Both are blended with
// the average across sources in proportion to the evidence, so a handful of clips can't
// outrank hundreds, and an unexplored source starts as an average one, not a dud.
const PRIOR_CLIPS = 20,
  PRIOR_INSPECTED = 20;
export function averageRate(sources: SourceRow[]) {
  const inspected = sources.reduce((a, s) => a + s.inspected, 0);
  return inspected
    ? sources.reduce((a, s) => a + s.accepted, 0) / inspected
    : 0.3;
}
export function priority(
  source: SourceRow,
  hist: number[] | undefined,
  gaps: number[],
  target: number,
  meanRate = 0.3,
) {
  const weights = gaps.map((g) => g / Math.max(1, target));
  const average = weights.reduce((a, b) => a + b, 0) / BUCKETS;
  const total = hist ? hist.reduce((a, b) => a + b, 0) : 0;
  const observed = total
    ? hist!.reduce((sum, n, i) => sum + (n / total) * weights[i], 0)
    : average;
  const fit =
    (observed * total + average * PRIOR_CLIPS) / (total + PRIOR_CLIPS);
  const rate =
    (source.accepted + meanRate * PRIOR_INSPECTED) /
    (source.inspected + PRIOR_INSPECTED);
  return fit * rate;
}

export function plan(
  sources: SourceRow[],
  hists: Map<string, number[]>,
  gaps: number[],
  target: number,
  maxPages: number,
  now = Date.now(),
) {
  const open = sources.filter(
    (s) =>
      s.status !== "retired" &&
      !(s.exhausted_at && now - s.exhausted_at < RULES.revisitAfterExhausted),
  );
  const visits: string[] = [];
  const taken = new Map<string, number>();
  const take = (id: string) => {
    if (visits.length >= maxPages) return;
    if ((taken.get(id) || 0) >= RULES.pagesPerSource) return;
    visits.push(id);
    taken.set(id, (taken.get(id) || 0) + 1);
  };
  // 1. Keep every trusted seed moving at least daily, oldest visit first.
  open
    .filter((s) => s.origin === "seed" && now - s.last_visit >= RULES.seedDaily)
    .sort((a, b) => a.last_visit - b.last_visit)
    .forEach((s) => take(s.id));
  // 2. One exploration page for the probation source waiting longest.
  const trial = open
    .filter((s) => s.status === "probation")
    .sort((a, b) => a.last_visit - b.last_visit)[0];
  if (trial) take(trial.id);
  if (!gaps.some((g) => g > 0)) return visits.slice(0, maxPages);
  // 3. Fill the rest greedily by expected gap-filling yield: the best source takes its
  //    full share of consecutive pages before the next one gets any. Trial sources only
  //    ever get the single exploration page above until they earn promotion.
  const meanRate = averageRate(sources);
  const ranked = open
    .filter((s) => s.status === "active")
    .map((s) => ({
      s,
      p: priority(s, hists.get(s.id), gaps, target, meanRate),
    }))
    .sort((a, b) => b.p - a.p);
  for (const { s } of ranked)
    for (let page = 0; page < RULES.pagesPerSource; page++) take(s.id);
  return visits;
}

// Popularity floor for clips from sources that aren't trusted seeds. Hidden like
// counts don't count against a clip.
export type Quality = { minViews: number; minLikeRatio: number };
export const DEFAULT_QUALITY: Quality = { minViews: 5000, minLikeRatio: 0.005 };
export function passesQuality(
  views: number | undefined,
  likes: number | undefined,
  q: Quality,
) {
  if (views === undefined || !Number.isFinite(views)) return false;
  if (views < q.minViews) return false;
  return likes === undefined || !views || likes / views >= q.minLikeRatio;
}
// The floor tracks the 10th percentile of trusted seed clips, clamped to sane bounds.
export function calibrate(
  samples: { views: number; likes: number | null }[],
): Quality {
  if (samples.length < 100) return DEFAULT_QUALITY;
  const pct = (values: number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.1)];
  const clamp = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v));
  const ratios = samples
    .filter((s) => s.likes !== null && s.views > 0)
    .map((s) => s.likes! / s.views);
  return {
    minViews: Math.round(clamp(pct(samples.map((s) => s.views)), 1000, 100000)),
    minLikeRatio: ratios.length
      ? clamp(pct(ratios), 0.002, 0.03)
      : DEFAULT_QUALITY.minLikeRatio,
  };
}

// After each page: trial sources earn promotion or are dropped; seeds are never
// auto-retired for low yield (ratings can still retire them).
export function review(
  s: SourceRow,
): { status: SourceStatus; reason: string } | null {
  const rate = s.inspected ? s.accepted / s.inspected : 0;
  if (s.origin === "seed" || s.status === "retired") return null;
  if (s.pages >= RULES.retirePages && rate < RULES.retireRate)
    return { status: "retired", reason: "low-yield" };
  if (
    s.status === "probation" &&
    s.inspected >= RULES.promoteInspected &&
    rate >= RULES.promoteRate
  )
    return { status: "active", reason: "promoted" };
  return null;
}

// A creator's uploads playlist id from a channel id (UC… → UU…).
export function uploadsFor(channelId: string) {
  return /^UC[\w-]{22}$/.test(channelId) ? "UU" + channelId.slice(2) : null;
}
