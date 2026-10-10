import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Shuffle,
  Clock,
  Users,
  Trophy,
  ChevronRight,
  Link as LinkIcon,
  Check,
  Flag,
  Star,
  Crown,
  Swords,
  Tv,
  Play,
} from "lucide-react";
import { createRoom, navigate, request, submitLink, authed } from "./api";
import { DEFAULT_SETTINGS, type Video } from "../shared/model";
import { Player } from "./Player";
import { Challenge } from "./Setup";
import { revealPlayer } from "./presentation";
import { Burst, TvSet } from "./Brand";
export function Submit({ onVideo }: { onVideo?: (v: Video) => void }) {
  const [open, setOpen] = useState(false),
    [url, setUrl] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState("");
  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const r = await submitLink(url, token);
      onVideo?.(r.video);
      setMessage(
        r.existing
          ? "Already in the catalogue. Ready to pick."
          : "Added to the public catalogue.",
      );
      setUrl("");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="submit-block">
      <button className="text-button" onClick={() => setOpen(!open)}>
        <LinkIcon size={16} /> Have a clip in mind? Paste a link{" "}
        <ChevronRight size={16} />
      </button>
      {open ? (
        <div className="submit-form">
          <label className="sr-only" htmlFor="video-url">
            YouTube video URL
          </label>
          <input
            id="video-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://youtu.be/…"
          />
          <button
            className="button small"
            disabled={busy || !url}
            onClick={submit}
          >
            {busy ? "Checking…" : "Add video"}
            <ArrowUpRight size={16} />
          </button>
          <Challenge onToken={setToken} />
          <p className="muted">
            Eligible links join the public catalogue automatically.
          </p>
        </div>
      ) : null}
      {message ? (
        <p className="inline-message" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
export function Report({ video }: { video: Video }) {
  const [sent, setSent] = useState(false);
  return (
    <button
      className="text-button report"
      disabled={sent}
      onClick={async () => {
        const reason = prompt("Why are you reporting this video?");
        if (!reason) return;
        try {
          await authed("/api/report", { videoId: video.id, reason });
          setSent(true);
        } catch (e) {
          alert((e as Error).message);
        }
      }}
    >
      {sent ? <Check size={14} /> : <Flag size={14} />}{" "}
      {sent ? "Reported" : "Report"}
    </button>
  );
}
export function Discover({ onSetup }: { onSetup: () => void }) {
  const [bucket, setBucket] = useState("all"),
    [total, setTotal] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState("");
  useEffect(() => {
    request<{ total: number }>("/api/catalogue?limit=1")
      .then((r) => setTotal(r.total))
      .catch((e) => setError(e.message));
  }, []);
  async function surf() {
    setBusy(true);
    try {
      const settings = { ...DEFAULT_SETTINGS, mode: "browse" as const };
      const r = await createRoom(
        localStorage.getItem("c30:name") || "You",
        settings,
        token,
      );
      sessionStorage.setItem("c30:autoNext", r.id);
      sessionStorage.setItem("c30:firstBucket", bucket);
      navigate(`room/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="page-heading compact surf-heading">
        <div>
          <span className="sticker-tag teal">
            WARM-UP ROUND · CHANNEL SURFING
          </span>
          <h1>
            Flick the dial.
            <br />
            <span className="pop teal">Find the funny.</span>
          </h1>
          <p>
            Random tiny comedy, one to thirty seconds at a time. Rate what
            cracks you up and help crown the best clip for every length.
          </p>
        </div>
        <Burst className="count-burst">
          <strong>{total || "…"}</strong>
          <small>clips on the dial</small>
        </Burst>
      </section>
      <div className="discover-grid">
        <section className="watch-panel">
          {/* The main action sits on the screen itself, not below the fold. */}
          <Player
            overlay={
              <button
                className="screen-overlay tune-in"
                disabled={busy || !total}
                onClick={surf}
              >
                <span className="play-circle static" aria-hidden="true">
                  <Play fill="currentColor" size={30} />
                </span>
                <strong>{busy ? "Tuning in…" : "Tune me in"}</strong>
                <small>
                  {bucket === "all"
                    ? "A random clip, 1 to 30 seconds"
                    : `Only ${bucket}-second clips`}
                </small>
              </button>
            }
          />
          <div className="surf-controls remote">
            <label>
              <Clock size={18} />
              <select
                aria-label="Video length"
                value={bucket}
                onChange={(e) => setBucket(e.target.value)}
              >
                <option value="all">Any length · 1–30s</option>
                {Array.from({ length: 30 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}-second bucket
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button coral"
              disabled={busy || !total}
              onClick={surf}
            >
              <Shuffle size={19} />
              {busy ? "Tuning in…" : "Tune me in"}
            </button>
          </div>
          <Challenge onToken={setToken} />
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
          {!total && !error ? (
            <p className="empty-note">
              The catalogue is warming up. Connect the collector or add a
              YouTube link.
            </p>
          ) : null}
          <Submit />
        </section>
        <aside className="discovery-aside">
          <div className="party-card">
            <div className="party-art" aria-hidden="true">
              <span className="avatar a1">☺</span>
              <span className="avatar a2">✦</span>
              <span className="avatar a3">☻</span>
              <span className="speech">HAHA!</span>
            </div>
            <h2>
              Same clip.
              <br />
              Different opinions.
            </h2>
            <p>
              Start a room, send the link, and find your collective sense of
              humour.
            </p>
            <button className="button grape full" onClick={onSetup}>
              Watch with friends
              <Users size={18} />
            </button>
            <small>Up to 16 people. Zero sign-ups.</small>
          </div>
          <a className="challenge-card" href="#clash">
            <Trophy size={30} />
            <span>
              <strong>Got a champion?</strong>
              <small>Draft your funniest clip and make it fight.</small>
            </span>
            <ArrowUpRight size={20} />
          </a>
        </aside>
      </div>
    </>
  );
}
const SHELF_COLOURS = ["tangerine", "teal", "grape", "butter"];
export function Leaderboard() {
  const [buckets, setBuckets] = useState<
      { bucket: number; count: number; winner: Video | null }[]
    >([]),
    [error, setError] = useState(""),
    [selected, setSelected] = useState<Video>(),
    [shelf, setShelf] = useState(0),
    [loading, setLoading] = useState(true);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    request<typeof buckets>("/api/leaderboards")
      .then((result) => {
        if (alive) setBuckets(result);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (selected) revealPlayer(preview.current);
  }, [selected?.id]);
  const shownBuckets = shelf
    ? buckets.filter(
        (b) => b.bucket > (shelf - 1) * 10 && b.bucket <= shelf * 10,
      )
    : buckets;
  return (
    <>
      <section className="page-heading">
        <div>
          <span className="sticker-tag grape">THE HALL OF FAME</span>
          <h1>
            Every second
            <br />
            <span className="pop">has a champ.</span>
          </h1>
          <p>
            Thirty lengths. Thirty title holders. Rated by people here, not
            YouTube.
          </p>
        </div>
      </section>
      {error ? <p className="error">{error}</p> : null}
      <div className="library-toolbar">
        <div className="shelf-tabs" role="group" aria-label="Duration shelves">
          {["All lengths", "1–10s", "11–20s", "21–30s"].map((label, i) => (
            <button
              key={label}
              aria-pressed={shelf === i}
              onClick={() => setShelf(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="library-inventory">
          {loading
            ? "Counting contenders…"
            : `${buckets.reduce((total, b) => total + b.count, 0)} contenders · 30 titles`}
        </span>
      </div>
      {selected ? (
        <div className="leader-preview" ref={preview}>
          <div className="preview-caption">
            <span className="sticker-tag">
              NOW SHOWING · {selected.duration}s
            </span>
            <button
              className="text-button"
              onClick={() => setSelected(undefined)}
            >
              Close preview
            </button>
          </div>
          <Player video={selected} privateView />
          <h3>{selected.title}</h3>
        </div>
      ) : null}
      {loading ? (
        <p className="library-loading" role="status">
          Polishing the trophies…
        </p>
      ) : null}
      <div className="leader-grid" key={shelf}>
        {shownBuckets.map((b, i) => (
          <button
            key={b.bucket}
            className={`leader-card c-${SHELF_COLOURS[b.bucket % 4]}`}
            style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
            disabled={!b.winner}
            onClick={() => setSelected(b.winner!)}
          >
            <div className="leader-top">
              <strong>
                {b.bucket}
                <small>sec</small>
              </strong>
              <Trophy size={22} />
            </div>
            <div className="leader-cover" aria-hidden="true">
              {b.winner?.thumbnail ? (
                <img src={b.winner.thumbnail} alt="" loading="lazy" />
              ) : (
                <span className="cover-face">{b.winner ? "▶" : "?"}</span>
              )}
            </div>
            <h3>{b.winner?.title || "An open throne."}</h3>
            <p>{b.winner?.creator || "No eligible clips yet."}</p>
            <div className="leader-foot">
              {b.winner?.count ? (
                <span>
                  <Star size={13} />
                  {b.winner.average?.toFixed(1)} · {b.winner.count}{" "}
                  {b.winner.count === 1 ? "rating" : "ratings"}
                </span>
              ) : (
                <span />
              )}
              <span className="status-chip">
                {(b.winner?.count || 0) >= 10 && (b.winner?.sessions || 0) >= 3
                  ? "Established"
                  : b.winner?.count
                    ? "Provisional"
                    : b.winner
                      ? "First laugh needed"
                      : "Empty"}
              </span>
            </div>
            <small>{b.count} contenders</small>
          </button>
        ))}
      </div>
    </>
  );
}
export function ClashHome({ onSetup }: { onSetup: () => void }) {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="sticker-tag">THE 30-SECOND COMEDY KNOCKOUT</span>
          <h1>
            Funniest clip
            <br />
            <span className="pop">wins.</span>
          </h1>
          <p>
            Everyone gets a secret hand of ten tiny videos. Back your best, go
            head-to-head, and let the room crown a champion.
          </p>
          <div className="hero-actions">
            <button className="button coral big" onClick={onSetup}>
              Start a Clash
              <Swords size={22} />
            </button>
            <a className="button outline" href="#discover">
              Just surf clips
              <Tv size={18} />
            </a>
          </div>
          <ul className="hero-facts">
            <li>2–16 players</li>
            <li>No sign-ups</li>
            <li>1–30 sec clips</li>
          </ul>
        </div>
        <div className="hero-stage" aria-hidden="true">
          <TvSet
            className="tv-hero"
            panel={
              <>
                <span className="channel-readout">
                  <i className="tv-led" />
                  LIVE
                </span>
                <span className="bucket-readout">R1</span>
              </>
            }
          >
            <div className="vs-screen">
              <div className="vs-card a">
                <b>A</b>
                <span>Cat vs. cucumber</span>
              </div>
              <Burst className="vs-burst">VS</Burst>
              <div className="vs-card b">
                <b>B</b>
                <span>Dad meets rake</span>
              </div>
              <div className="vs-ticker">
                <span>
                  ROUND 1 · THE ROOM IS VOTING · WHO BROUGHT THE LAUGHS?
                </span>
              </div>
            </div>
          </TvSet>
          <Burst className="float-sticker s1">HA!</Burst>
          <span className="float-sticker s2">★</span>
          <span className="float-sticker s3">30s MAX</span>
        </div>
      </section>
      <section className="steps">
        <h2 className="section-title">How a Clash works</h2>
        <div className="step-grid">
          <article className="step c-tangerine">
            <span className="step-num">1</span>
            <Shuffle size={30} />
            <h3>Get dealt ten.</h3>
            <p>
              Ten unexpected videos just for you. Nobody else sees your cards.
              Watch them privately.
            </p>
          </article>
          <article className="step c-teal">
            <span className="step-num">2</span>
            <Crown size={30} />
            <h3>Back your best.</h3>
            <p>
              Pick the one that made you snort. Or bring a favourite with a
              YouTube link.
            </p>
          </article>
          <article className="step c-grape">
            <span className="step-num">3</span>
            <Trophy size={30} />
            <h3>Battle it out.</h3>
            <p>
              Clips meet head-to-head. Everyone watches together and votes. Last
              clip standing wins.
            </p>
          </article>
        </div>
      </section>
      <section className="mode-cards">
        <article className="mode-card">
          <LinkIcon size={26} />
          <h3>Bring a favourite</h3>
          <p>
            Already have a clip that never misses? Submit its YouTube link or
            pick from the catalogue.
          </p>
        </article>
        <article className="mode-card">
          <Clock size={26} />
          <h3>Your length, your rules</h3>
          <p>
            Choose an exact second, a maximum, or a range. Every contender plays
            by the same rule.
          </p>
        </article>
        <a className="mode-card surf-link" href="#discover">
          <Tv size={26} />
          <h3>
            Warm up first <ArrowUpRight size={20} />
          </h3>
          <p>Channel surf random clips solo or with friends and rate them.</p>
        </a>
      </section>
    </>
  );
}
