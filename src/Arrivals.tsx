import { useEffect, useRef, useState } from "react";
import {
  Check,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  ListVideo,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Player } from "./Player";
import { authed, request } from "./api";
import { Report } from "./Catalogue";
import { LAUGHS, LaughFace, RateOverlay, typing } from "./Faces";
import { revealPlayer } from "./presentation";
import type { Video } from "../shared/model";

type Arrival = Video & { addedAt: number; kept: boolean; mine?: number };
const REASONS = ["Not funny", "Off-taste", "Broken", "Duplicate"];
// Set by the Admin screen after a successful sign-in, so everyone else is spared
// a pointless call to the protected API.
export const OWNER_HINT = "cc:owner";

function ago(at: number) {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 60) return minutes < 2 ? "just now" : `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

export function Arrivals() {
  const [videos, setVideos] = useState<Arrival[]>([]),
    [index, setIndex] = useState(0),
    [more, setMore] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [owner, setOwner] = useState(false),
    [hideKept, setHideKept] = useState(false),
    [watched, setWatched] = useState<Set<string>>(new Set()),
    [broken, setBroken] = useState<Set<string>>(new Set()),
    [busy, setBusy] = useState(false);
  const stage = useRef<HTMLElement>(null);
  async function load(offset: number) {
    setLoading(true);
    try {
      const page = await authed<{ videos: Arrival[]; more: boolean }>(
        `/api/arrivals?offset=${offset}`,
      );
      setVideos((old) => (offset ? [...old, ...page.videos] : page.videos));
      setMore(page.more);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load(0);
    let owned = false;
    try {
      owned = localStorage.getItem(OWNER_HINT) === "1";
    } catch {
      /* no hint, no owner controls */
    }
    if (owned)
      request("/api/admin/me")
        .then(() => setOwner(true))
        .catch(() => {});
  }, []);
  const shown = owner && hideKept ? videos.filter((v) => !v.kept) : videos;
  const video = shown[Math.min(index, shown.length - 1)];
  const position = video ? shown.indexOf(video) : 0;
  function choose(next: number) {
    setIndex(next);
    // Only when you picked a clip from the list below the player on a phone.
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) revealPlayer(stage.current);
  }
  const patch = (id: string, change: Partial<Arrival>) =>
    setVideos((list) =>
      list.map((v) => (v.id === id ? { ...v, ...change } : v)),
    );
  async function rate(score: number) {
    if (!video) return;
    const before = video.mine;
    patch(video.id, { mine: score });
    try {
      await authed("/api/rate", { videoId: video.id, score });
    } catch (e) {
      patch(video.id, { mine: before });
      setError((e as Error).message);
    }
  }
  async function keep() {
    if (!video) return;
    setBusy(true);
    try {
      await request("/api/admin/keep", {
        videoId: video.id,
        kept: !video.kept,
      });
      patch(video.id, { kept: !video.kept });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(reason: string) {
    if (!video) return;
    setBusy(true);
    try {
      await request("/api/admin/block", { videoId: video.id, reason });
      setVideos((list) => list.filter((v) => v.id !== video.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // Next clip, fetching the next page when you reach the end of the list.
  async function goNext() {
    if (position < shown.length - 1) choose(position + 1);
    else if (more && !loading) {
      await load(videos.length);
      setIndex(position + 1);
    }
  }
  // Arrow keys step through the list.
  const step = useRef<(by: number) => void>(() => {});
  step.current = (by) => {
    const next = position + by;
    if (by > 0) void goNext();
    else if (next >= 0) choose(next);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === "ArrowRight") step.current(1);
      else if (e.key === "ArrowLeft") step.current(-1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  const canRate = !!video && (watched.has(video.id) || !!video.mine);
  return (
    <>
      <section className="page-heading compact review-heading">
        <div>
          <span className="sticker-tag teal">
            NEW ARRIVALS · FRESH EVERY THREE HOURS
          </span>
          <h1>
            Hot off the conveyor.
            <br />
            <span className="pop teal">Any good?</span>
          </h1>
          <p>
            The newest clips our collector found. Watch to the end, pick a face,
            report anything off. Your ratings shape the Hall of Fame and Surf.
          </p>
        </div>
      </section>
      {error ? (
        <p className="error" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss error">
            ×
          </button>
        </p>
      ) : null}
      {loading && !videos.length ? (
        <p role="status">Unpacking the newest clips…</p>
      ) : video ? (
        <div className="review-layout">
          <section className="watch-panel review-panel" ref={stage}>
            <div className="review-transport">
              <div className="section-heading">
                <h2>
                  Clip {position + 1} of {shown.length}
                </h2>
                <span>ADDED {ago(video.addedAt).toUpperCase()}</span>
              </div>
              <div className="transport-buttons">
                <button
                  className="button outline small"
                  disabled={position === 0}
                  onClick={() => choose(position - 1)}
                >
                  <ChevronLeft size={16} /> Previous
                </button>
                <button
                  className={`button small coral ${video.mine || broken.has(video.id) ? "nudge" : ""}`}
                  disabled={position === shown.length - 1 && !more}
                  onClick={goNext}
                >
                  Next clip <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <Player
              video={video}
              privateView
              onEnded={() => setWatched((set) => new Set(set).add(video.id))}
              onError={() => setBroken((set) => new Set(set).add(video.id))}
              controls={
                <button
                  className={`tv-control next ${video.mine || broken.has(video.id) ? "nudge" : ""}`}
                  disabled={position === shown.length - 1 && !more}
                  onClick={goNext}
                  aria-label="Next clip"
                  title="Next clip (→)"
                >
                  <SkipForward size={18} fill="currentColor" />
                  <span>NEXT</span>
                </button>
              }
              overlay={
                <RateOverlay
                  key={video.id}
                  open={canRate}
                  mine={video.mine}
                  onRate={rate}
                />
              }
            />
            <div className="clip-heading">
              <div>
                <h3>{video.title}</h3>
                <p>
                  {video.creator} · {video.duration}s ·{" "}
                  {video.count
                    ? `rated ${video.average?.toFixed(1)} by ${video.count}`
                    : "no ratings yet"}
                </p>
              </div>
              <Report video={video} />
            </div>
            <p className="arrival-status" role="status">
              {broken.has(video.id) && !video.mine
                ? "This one won’t play. Skip to the next clip."
                : video.mine
                  ? `You said “${LAUGHS[video.mine - 1]}”. Tap the badge on the screen to change it.`
                  : canRate
                    ? "Rate it on the screen: tap a face or press 1 to 5."
                    : "Watch to the end and the faces pop up on the screen."}{" "}
              <span>Use ← → to move between clips.</span>
            </p>
            {owner ? (
              <div className="owner-bar">
                <span className="sticker-tag grape">
                  <ShieldCheck size={13} /> OWNER
                </span>
                <button
                  className={`button small ${video.kept ? "dark" : "outline"}`}
                  disabled={busy}
                  onClick={keep}
                  aria-pressed={video.kept}
                >
                  <Check size={16} /> {video.kept ? "Kept" : "Keep"}
                </button>
                <span className="owner-remove">
                  <Trash2 size={15} /> Remove:
                  {REASONS.map((r) => (
                    <button
                      key={r}
                      className="reason-chip"
                      disabled={busy}
                      onClick={() => remove(r)}
                    >
                      {r}
                    </button>
                  ))}
                </span>
              </div>
            ) : null}
          </section>
          <aside className="preview-stack" aria-label="New arrivals">
            <div className="stack-heading">
              <ListVideo size={19} />
              <h2>Just in</h2>
              <span>{shown.length}</span>
            </div>
            <p>
              {owner
                ? "Keep the good ones, remove the rest. Removed clips never come back."
                : "Newest at the top. Faces show what you rated."}
            </p>
            {owner ? (
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={hideKept}
                  onChange={(e) => {
                    setHideKept(e.target.checked);
                    setIndex(0);
                  }}
                />
                Hide clips I’ve kept
              </label>
            ) : null}
            <div className="stack-list">
              {shown.map((v, i) => (
                <button
                  key={v.id}
                  aria-pressed={v.id === video.id}
                  onClick={() => choose(i)}
                >
                  <span className="stack-number">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <strong>{v.title}</strong>
                  <small className="stack-meta">
                    {v.mine ? <LaughFace level={v.mine} /> : null}
                    {owner && v.kept ? (
                      <Check size={14} aria-label="Kept" />
                    ) : null}
                    {v.duration}s
                  </small>
                </button>
              ))}
            </div>
            {more ? (
              <button
                className="button outline small full"
                disabled={loading}
                onClick={() => load(videos.length)}
              >
                {loading ? "Loading…" : "Load 30 more"}
              </button>
            ) : null}
          </aside>
        </div>
      ) : (
        <p>
          {owner && hideKept
            ? "You’ve kept everything here. Untick “Hide clips I’ve kept” to see them."
            : "No new clips right now. The collector checks again every three hours."}
        </p>
      )}
    </>
  );
}
