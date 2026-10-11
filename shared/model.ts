export type LengthRule = {
  kind: "exact" | "max" | "range";
  min: number;
  max: number;
};
export type Video = {
  id: string;
  title: string;
  creator: string;
  thumbnail: string;
  duration: number;
  bucket: number;
  language: string;
  source: string;
  validatedAt: number;
  demo?: boolean;
  channelId?: string;
  views?: number;
  likes?: number;
  average?: number;
  count?: number;
  score?: number;
  sessions?: number;
};
export type Settings = {
  mode: "browse" | "tournament";
  format: "hand" | "favourite";
  rule: LengthRule;
  maxPlayers: number;
  language: "english" | "any";
};
export type Member = {
  id: string;
  name: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt?: number;
  spectator: boolean;
};
export type Entry = { id: string; video: Video; owner: string };
export type Match = {
  id: string;
  round: number;
  a: string;
  b?: string;
  winner?: string;
  order: string[];
  decision?: "votes" | "bye" | "random";
};
export type Round = {
  id: string;
  video: Video;
  expected: string[];
  ready: string[];
  ended: string[];
  failed: string[];
  startedAt?: number;
  preparedAt: number;
  retries: number;
  /** Viewers voting to skip this clip; a majority of the room changes channel. */
  skips?: string[];
};
export type Phase =
  | "lobby"
  | "draft"
  | "ready"
  | "countdown"
  | "playing"
  | "rating"
  | "results"
  | "voting"
  | "paused"
  | "complete";
export type RatingEvent = {
  id: string;
  guestId: string;
  videoId: string;
  score: number;
  sessionId: string;
  at: number;
};
export type RoomState = {
  id: string;
  host: string;
  settings: Settings;
  members: Member[];
  phase: Phase;
  hands: Record<string, Video[]>;
  picks: Record<string, Video>;
  entries: Entry[];
  matches: Match[];
  matchIndex: number;
  matchClip: number;
  round?: Round;
  votes: Record<string, string>;
  matchWatched: Record<string, string[]>;
  voteAttempt: number;
  voteDeadline?: number;
  champion?: string;
  seen: string[];
  /** The host's last channel choice, reused when the room votes to skip. */
  lastTarget?: string;
  creators: string[];
  ratings: Record<string, Record<string, number>>;
  outbox: RatingEvent[];
  commandIds: string[];
  version: number;
  lastActive: number;
  closed?: boolean;
  notice?: string;
  roster: string[];
};
export type RoomView = Omit<
  RoomState,
  "hands" | "picks" | "votes" | "outbox" | "commandIds" | "entries" | "ratings"
> & {
  hand: Video[];
  pick?: Video;
  picked: string[];
  entries: (Omit<Entry, "owner"> & { owner?: string })[];
  vote?: string;
  voteCount: number;
  myRating?: number;
  results: { videoId: string; average: number; count: number }[];
};
export type Command = {
  id: string;
  type: string;
  roundId?: string;
  matchId?: string;
  videoId?: string;
  score?: number;
  choice?: string;
  name?: string;
  memberId?: string;
  target?: string;
  settings?: Settings;
};
export const DEFAULT_SETTINGS: Settings = {
  mode: "tournament",
  format: "hand",
  rule: { kind: "max", min: 1, max: 30 },
  maxPlayers: 16,
  language: "english",
};
export function validateSettings(input: unknown): Settings {
  const s = input as Settings;
  if (
    !s ||
    !["browse", "tournament"].includes(s.mode) ||
    !["hand", "favourite"].includes(s.format) ||
    !["english", "any"].includes(s.language) ||
    !Number.isInteger(s.maxPlayers) ||
    s.maxPlayers < 2 ||
    s.maxPlayers > 16
  )
    throw new Error("Invalid room settings.");
  const r = s.rule;
  if (
    !r ||
    !["exact", "max", "range"].includes(r.kind) ||
    !Number.isInteger(r.min) ||
    !Number.isInteger(r.max) ||
    r.min < 1 ||
    r.max > 30 ||
    r.min > r.max
  )
    throw new Error("Choose a length between 1 and 30 seconds.");
  return {
    ...s,
    rule: {
      ...r,
      min: r.kind === "max" ? 1 : r.kind === "exact" ? r.max : r.min,
    },
  };
}
export function eligible(v: Video, r: LengthRule) {
  return (
    v.duration >= 1 &&
    v.duration <= 30 &&
    (r.kind === "exact"
      ? v.bucket === r.max
      : v.duration >= r.min && v.duration <= r.max)
  );
}
export function parseDuration(value: string): number {
  const m =
    /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(
      value,
    );
  return m
    ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
    : NaN;
}
export function youtubeId(input: string): string {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    throw new Error("Paste a complete YouTube URL.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:")
    throw new Error("Use a YouTube web link.");
  const host = u.hostname.toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1];
  else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host))
    id =
      u.pathname === "/watch"
        ? u.searchParams.get("v")
        : /^\/(shorts|embed)\//.test(u.pathname)
          ? u.pathname.split("/")[2]
          : null;
  if (!id || !/^[\w-]{11}$/.test(id))
    throw new Error("This is not a supported YouTube video link.");
  return id;
}
export function fromYouTube(
  item: any,
  source: string,
  now = Date.now(),
): Video | null {
  if (
    !item?.id ||
    !/^[\w-]{11}$/.test(item.id) ||
    item.status?.privacyStatus !== "public" ||
    item.status?.embeddable !== true ||
    item.status?.madeForKids === true ||
    item.snippet?.liveBroadcastContent !== "none" ||
    item.contentDetails?.contentRating?.ytRating === "ytAgeRestricted" ||
    item.liveStreamingDetails
  )
    return null;
  const duration = parseDuration(item.contentDetails?.duration || "");
  if (!Number.isFinite(duration) || duration < 1 || duration > 30) return null;
  // YouTube sends counts as strings and omits hidden ones.
  const count = (value: unknown) => {
    const n = Number(value);
    return value === undefined || value === null || !Number.isFinite(n)
      ? undefined
      : Math.max(0, Math.round(n));
  };
  const channelId = String(item.snippet?.channelId || "");
  return {
    ...(/^UC[\w-]{22}$/.test(channelId) ? { channelId } : {}),
    ...(count(item.statistics?.viewCount) !== undefined
      ? { views: count(item.statistics?.viewCount) }
      : {}),
    ...(count(item.statistics?.likeCount) !== undefined
      ? { likes: count(item.statistics?.likeCount) }
      : {}),
    id: item.id,
    title: String(item.snippet?.title || "Untitled video").slice(0, 200),
    creator: String(item.snippet?.channelTitle || "Unknown creator").slice(
      0,
      120,
    ),
    thumbnail: `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`,
    duration,
    bucket: Math.floor(duration + 0.5),
    language:
      item.snippet?.defaultAudioLanguage ||
      item.snippet?.defaultLanguage ||
      "unknown",
    source,
    validatedAt: now,
  };
}
export function shuffle<T>(items: readonly T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function ruleLabel(r: LengthRule) {
  const min = r.kind === "max" ? 1 : r.min;
  if (r.kind === "exact") return `Exactly ${r.max}s`;
  if (min === 1) return r.max === 30 ? "Any length" : `Up to ${r.max}s`;
  return `${min}–${r.max}s`;
}
export function rank(sum: number, count: number) {
  return (sum + 30) / (count + 10);
}
// When a viewer has watched enough to vote. Clips <=2s need their full runtime;
// up to 10s they may leave a short outro unwatched; from 10s up voting opens halfway
// (never before 8s), so long clips don't make the room wait for the punchline twice.
export function votingTime(duration: number) {
  if (duration <= 2) return duration;
  if (duration <= 10) return duration - Math.max(2, duration * 0.1);
  return Math.max(8, duration * 0.5);
}
