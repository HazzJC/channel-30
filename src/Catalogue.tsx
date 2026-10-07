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
  Zap,
  Radio,
} from "lucide-react";
import { createRoom, navigate, request, submitLink, authed } from "./api";
import { DEFAULT_SETTINGS, type Video } from "../shared/model";
import { Player } from "./Player";
import { Challenge } from "./Setup";
import { revealPlayer } from "./presentation";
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
      <section className="hero">
        <div>
          <span className="eyebrow">
            <i className="red-dot" /> INDEPENDENT TELEVISION. QUESTIONABLE
            TASTE.
          </span>
          <h1>
            Small clips.
            <br />
            <span>Big nonsense.</span>
          </h1>
          <p>
            Welcome to the internet’s least predictable TV station.
            <br />
            Tune in. Bring your people. Find your kind of funny.
          </p>
        </div>
        <div className="hero-objects" aria-hidden="true">
          <div className="broadcast-pass">
            <Radio size={25} />
            <span>MEMBER OF THE</span>
            <strong>
              short attention
              <br />
              club.
            </strong>
            <small>NO CONTEXT REQUIRED</small>
            <div className="pass-barcode" />
          </div>
          <div className="hero-stamp">
            <span>MAXIMUM</span>
            <strong>30</strong>
            <span>SECONDS OF NONSENSE</span>
            <i>✦</i>
          </div>
          <span className="sticker-zap">
            <Zap fill="currentColor" size={31} />
          </span>
        </div>
      </section>
      <div className="discover-grid">
        <section className="watch-panel">
          <div className="section-heading">
            <h2>
              <span className="live-pill">ON AIR</span> The surprise channel
            </h2>
            <span>
              {total ? `${total} CLIPS ON THE DIAL` : "FINDING THE SIGNAL"}
            </span>
          </div>
          <div className="surf-controls tuning-console">
            <label>
              <Clock size={16} />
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
              <ArrowUpRight size={18} />
            </button>
          </div>
          <Player />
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
            <div className="party-art">
              <div className="avatar a1">☺</div>
              <div className="avatar a2">✦</div>
              <div className="avatar a3">☺</div>
              <div className="speech">HAHA.</div>
            </div>
            <span className="eyebrow">BETTER WITH YOUR PEOPLE</span>
            <h2>
              Same clip.
              <br />
              Different opinions.
            </h2>
            <p>
              Start a room, send the link, and find your collective sense of
              humour.
            </p>
            <button className="button dark full" onClick={onSetup}>
              Watch with friends
              <Users size={18} />
            </button>
            <small>Up to 16 people. Zero sign-ups.</small>
          </div>
          <div className="challenge-card">
            <Trophy size={23} />
            <div>
              <h3>Got a champion?</h3>
              <p>Draft your funniest clip. Let it battle.</p>
              <a href="#tournament">
                Enter tournament mode <ArrowUpRight size={16} />
              </a>
            </div>
          </div>
        </aside>
      </div>
      <div className="feature-strip">
        <div>
          <span>01</span>
          <strong>Find something unexpected.</strong>
          <p>Turn the dial. Follow the nonsense.</p>
        </div>
        <div>
          <span>02</span>
          <strong>Let your laughs count.</strong>
          <p>Your laugh is the only algorithm.</p>
        </div>
        <div>
          <span>03</span>
          <strong>Bring your friends along.</strong>
          <p>Watch together. Settle it in the bracket.</p>
        </div>
      </div>
    </>
  );
}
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
        <span className="eyebrow">THE COMMUNITY’S SHORTLIST</span>
        <h1>
          Every second
          <br />
          <span>has a favourite.</span>
        </h1>
        <p>
          Thirty lengths. Thirty contenders. Rated by people here, not YouTube.
        </p>
      </section>
      {error ? <p className="error">{error}</p> : null}
      <div className="library-toolbar">
        <div className="shelf-tabs" role="group" aria-label="Duration shelves">
          {["All tapes", "01–10s", "11–20s", "21–30s"].map((label, i) => (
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
            ? "CATALOGUING…"
            : `${buckets.reduce((total, b) => total + b.count, 0)} CONTENDERS · 30 SHELVES`}
        </span>
      </div>
      {selected ? (
        <div className="leader-preview" ref={preview}>
          <div className="preview-caption">
            <span className="eyebrow">
              NOW ON THE DECK · {selected.duration}s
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
          Finding the good tapes…
        </p>
      ) : null}
      <div className="leader-grid" key={shelf}>
        {shownBuckets.map((b) => (
          <button
            key={b.bucket}
            className="leader-card"
            disabled={!b.winner}
            onClick={() => setSelected(b.winner!)}
          >
            <div className="leader-top">
              <strong>
                {String(b.bucket).padStart(2, "0")}
                <small>s</small>
              </strong>
              <Trophy size={20} />
            </div>
            <div className="leader-cover" aria-hidden="true">
              {b.winner?.thumbnail ? (
                <img src={b.winner.thumbnail} alt="" loading="lazy" />
              ) : (
                <Radio size={38} />
              )}
              <span>CHANNEL 30 · VOL. {String(b.bucket).padStart(2, "0")}</span>
            </div>
            <h3>{b.winner?.title || "An open throne."}</h3>
            <p>{b.winner?.creator || "No eligible clips yet."}</p>
            <div className="leader-foot">
              <span>
                <Star size={13} />
                {b.winner?.count
                  ? `${b.winner.average?.toFixed(1)} · ${b.winner.count} ratings`
                  : "Awaiting ratings"}
              </span>
              <span>
                {(b.winner?.count || 0) >= 10 && (b.winner?.sessions || 0) >= 3
                  ? "Established"
                  : b.winner?.count
                    ? "Provisional"
                    : b.winner
                      ? "First laugh needed"
                      : "Empty shelf"}
              </span>
            </div>
            <small>{b.count} contenders</small>
          </button>
        ))}
      </div>
    </>
  );
}
export function TournamentIntro({ onSetup }: { onSetup: () => void }) {
  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">THE SHORT CLIP SHOWDOWN</span>
          <h1>
            Ten chances.
            <br />
            <span>One champion.</span>
          </h1>
          <p>
            Pick the funniest video in your private hand.
            <br />
            Then let the room decide who brought the laughs.
          </p>
          <button className="button coral" onClick={onSetup}>
            Create a tournament
            <Trophy size={19} />
          </button>
        </div>
        <div className="tournament-art">
          <div className="ticket t1">
            YOUR HAND<span>10</span>
          </div>
          <div className="ticket t2">
            <Trophy size={68} strokeWidth={1.2} />
            <strong>THE CHAMPION</strong>
          </div>
        </div>
      </section>
      <div className="format-info">
        <article>
          <Shuffle size={28} />
          <h2>Deal me ten.</h2>
          <p>
            Ten unexpected videos just for you. Nobody else gets your cards.
            Watch privately and back your funniest find.
          </p>
        </article>
        <article>
          <LinkIcon size={28} />
          <h2>Bring a favourite.</h2>
          <p>
            Already have a clip that never misses? Submit its YouTube link or
            pick from the catalogue.
          </p>
        </article>
        <article>
          <Clock size={28} />
          <h2>Your length. Your rules.</h2>
          <p>
            Choose an exact second bucket, a maximum, or a range. Every
            contender plays by the same rule.
          </p>
        </article>
      </div>
    </>
  );
}
