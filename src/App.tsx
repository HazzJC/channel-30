import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Swords,
  Tv,
  Trophy,
  Users,
  X,
  Info,
  ShieldCheck,
  ListVideo,
} from "lucide-react";
import { ClashHome, Discover, Leaderboard } from "./Catalogue";
import { RoomSetup } from "./Setup";
import { Room } from "./Room";
import { Review } from "./Review";
import { About } from "./About";
import { API, authed, navigate, request } from "./api";
import { Logo, LogoIntro } from "./Brand";
// "tournament" was the old home of the knockout; keep old links working.
const currentRoute = () => {
  const hash = location.hash.slice(1);
  return !hash || hash === "tournament" ? "clash" : hash;
};
export default function App() {
  const [route, setRoute] = useState(currentRoute),
    [landedHome] = useState(() => currentRoute() === "clash"),
    [setup, setSetup] = useState<"browse" | "tournament">(),
    [info, setInfo] = useState<"how" | "privacy">(),
    [demo, setDemo] = useState(false),
    [joinOpen, setJoinOpen] = useState(false),
    [code, setCode] = useState(""),
    [joinError, setJoinError] = useState("");
  useEffect(() => {
    const listener = () => {
      setRoute(currentRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", listener);
    request<{ demo: boolean }>("/api/health")
      .then((r) => setDemo(r.demo))
      .catch(() => {});
    return () => window.removeEventListener("hashchange", listener);
  }, []);
  const roomId = /^room\/([a-f0-9]{8})$/.exec(route)?.[1];
  function join() {
    const id = code
      .trim()
      .match(/(?:room\/)?([a-f0-9]{8})(?:$|\?)/i)?.[1]
      ?.toLowerCase();
    if (!id) {
      setJoinError("Enter an eight-character room code or full invite link.");
      return;
    }
    setJoinOpen(false);
    navigate(`room/${id}`);
  }
  return (
    <div className="app">
      {landedHome ? <LogoIntro /> : null}
      <header className="site-header">
        <a className="logo" href="#clash" aria-label="Clip Clash home">
          <Logo />
        </a>
        <nav aria-label="Main navigation">
          <a className={route === "clash" ? "active" : ""} href="#clash">
            <Swords size={17} />
            Clash
          </a>
          <a className={route === "discover" ? "active" : ""} href="#discover">
            <Tv size={17} />
            Surf
          </a>
          <a
            className={route === "leaderboard" ? "active" : ""}
            href="#leaderboard"
          >
            <Trophy size={17} />
            Hall of Fame
          </a>
          <a className={route === "review" ? "active" : ""} href="#review">
            <ListVideo size={17} />
            Fresh batch
          </a>
        </nav>
        <button
          className="button outline small"
          onClick={() => setJoinOpen(true)}
        >
          Join a room
          <ArrowUpRight size={16} />
        </button>
      </header>
      {demo ? (
        <div className="demo-banner">
          <Info size={15} />
          <span>
            Local demo · clips are simulated. Real YouTube discovery starts
            after account setup.
          </span>
          <a href="#admin">
            Collection health <ArrowUpRight size={13} />
          </a>
        </div>
      ) : null}
      <main key={route} className={`page page-${roomId ? "room" : route}`}>
        {roomId ? (
          <Room key={roomId} id={roomId} />
        ) : route === "leaderboard" ? (
          <Leaderboard />
        ) : route === "discover" ? (
          <Discover onSetup={() => setSetup("browse")} />
        ) : route === "admin" ? (
          <Admin />
        ) : route === "review" ? (
          <Review />
        ) : route === "about" ? (
          <About />
        ) : (
          <ClashHome onSetup={() => setSetup("tournament")} />
        )}
      </main>
      <footer>
        <div className="footer-brand">
          <a className="footer-logo" href="#clash" aria-label="Clip Clash home">
            <Logo />
          </a>
          <span>Tiny clips. Big showdowns.</span>
        </div>
        <div className="footer-links">
          <a href="#about">About this</a>
          <button onClick={() => setInfo("how")}>How it works</button>
          <button onClick={() => setInfo("privacy")}>
            Privacy & your data
          </button>
          <a href="#review">Latest review batch</a>
          <a href="#admin">Admin</a>
        </div>
        <span className="footer-note">
          1–30 seconds. That’s the whole point. Made by{" "}
          <a href="#about">Harry Chapman</a>.
        </span>
      </footer>
      {setup ? (
        <RoomSetup mode={setup} onClose={() => setSetup(undefined)} />
      ) : null}
      {joinOpen ? (
        <div className="modal-backdrop" onClick={() => setJoinOpen(false)}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="join-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close"
              onClick={() => setJoinOpen(false)}
              aria-label="Close"
            >
              <X />
            </button>
            <Users size={34} className="modal-icon" />
            <h2 id="join-title">Your people are waiting!</h2>
            <label>
              Room code or invite link
              <input
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. a1b2c3d4"
                onKeyDown={(e) => {
                  if (e.key === "Enter") join();
                }}
              />
            </label>
            {joinError ? <p className="error">{joinError}</p> : null}
            <button className="button coral full" onClick={join}>
              Find my room
              <ArrowUpRight size={17} />
            </button>
          </section>
        </div>
      ) : null}
      {info ? (
        <div className="modal-backdrop" onClick={() => setInfo(undefined)}>
          <section
            className="modal info-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="info-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close"
              onClick={() => setInfo(undefined)}
              aria-label="Close"
            >
              <X />
            </button>
            <span className="sticker-tag">CLIP CLASH</span>
            <h2 id="info-title">
              {info === "how"
                ? "Little clips. Big opinions."
                : "Your data, kept simple."}
            </h2>
            {info === "how" ? (
              <>
                <p>
                  Clip Clash is a comedy knockout for tiny videos. Channel surf
                  a catalogue of complete YouTube videos lasting one to thirty
                  seconds. Rate what makes you laugh and help find a community
                  favourite for each length.
                </p>
                <p>
                  In a tournament, choose your best clip from a private hand of
                  ten, or bring your own link. Play each pair together and vote
                  for the funniest. Last clip standing wins.
                </p>
                <p>
                  Voting opens with two seconds or 10% left, whichever is
                  longer. Clips of two seconds or less play in full. Browse
                  viewers can rate while the rest of the room catches up;
                  tournament voting waits for both contenders.
                </p>
                <p>
                  Exact lengths use rounded buckets. Maximum and range rules use
                  reported video duration before rounding.
                </p>
                <p>
                  Discovered and submitted videos are accepted automatically
                  after technical checks. Comedy quality and language aren’t
                  guaranteed; report anything unsuitable.
                </p>
              </>
            ) : (
              <>
                <p>
                  A guest credential stored in your browser lets you reconnect
                  and keeps repeat watches from creating extra ratings. We store
                  your nickname, app ratings, reports, and game results. Guest
                  identities do not prove one person per vote.
                </p>
                <p>
                  Rooms expire after 24 hours of inactivity. Completed results
                  are retained for 30 days. YouTube players may share data with
                  Google when loaded or played.
                </p>
                <p>
                  <a
                    href="https://policies.google.com/privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Google privacy policy
                  </a>{" "}
                  ·{" "}
                  <a
                    href="https://www.youtube.com/t/terms"
                    target="_blank"
                    rel="noreferrer"
                  >
                    YouTube terms
                  </a>
                </p>
                <button
                  className="button outline"
                  onClick={async () => {
                    try {
                      await authed("/api/guest/delete", {});
                      localStorage.removeItem("c30:session:v1");
                      localStorage.removeItem("c30:name");
                      sessionStorage.clear();
                      setInfo(undefined);
                      navigate("discover");
                    } catch (e) {
                      alert((e as Error).message);
                    }
                  }}
                >
                  Delete my ratings and reports
                </button>
              </>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
function Admin() {
  const [data, setData] = useState<any>(),
    [error, setError] = useState("");
  async function load() {
    try {
      setData(await request("/api/admin"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <section className="page-heading">
        <div>
          <span className="sticker-tag teal">
            <ShieldCheck size={15} /> COLLECTION & MODERATION
          </span>
          <h1>Behind the scenes.</h1>
          <p>Automatic acceptance. Visible health. Reactive moderation.</p>
        </div>
      </section>
      {error ? (
        <div className="error" role="alert">
          <p>{error}</p>
          <a
            className="button outline small"
            href={`${API}/api/admin`}
            target="_blank"
            rel="noreferrer"
          >
            Sign in to administration
          </a>{" "}
          <button className="button outline small" onClick={load}>
            Refresh health
          </button>
        </div>
      ) : null}
      {data ? (
        <>
          <div className="admin-health">
            <h2>Collector health</h2>
            {data.health ? (
              <>
                <strong>
                  {data.health.ok
                    ? "Last run succeeded"
                    : "Last run needs attention"}
                </strong>
                <p>{new Date(data.health.at).toLocaleString()}</p>
                <p>
                  Discovery:{" "}
                  {data.health.profile === "haiku-v1"
                    ? "Community meme playlists & internet oddities"
                    : "Legacy collection"}{" "}
                  · {data.health.searches || 0} searches ·{" "}
                  {data.health.playlistPages || 0} playlist pages
                </p>
                {data.health.profile === "haiku-v1" ? (
                  <p>
                    {data.health.filtered || 0} ineligible records skipped
                    before import.
                    {data.health.unavailablePlaylists?.length
                      ? ` ${data.health.unavailablePlaylists.length} source playlists unavailable.`
                      : ""}
                    {data.health.searchError
                      ? ` Related-playlist search needs attention: ${data.health.searchError}`
                      : ""}
                  </p>
                ) : null}
                {data.health.searchBudgetReached ? (
                  <p>
                    Search budget reached. Refreshes and playlist discovery
                    continue within their own limits.
                  </p>
                ) : null}
                <p>
                  Last successful collection:{" "}
                  {data.lastSuccess
                    ? new Date(data.lastSuccess.at).toLocaleString()
                    : "None recorded"}
                </p>
                <p>
                  Daily collector budget: {data.health.dailySearches || 0}/20
                  searches · {data.health.dailyReads || 0}/2,000 general reads
                </p>
                <div className="health-stats">
                  <span>
                    <b>{data.health.inspected || 0}</b> inspected
                  </span>
                  <span>
                    <b>{data.health.accepted || 0}</b> accepted / refreshed
                  </span>
                  <span>
                    <b>{data.health.refreshed || 0}</b> scheduled refreshes
                  </span>
                  <span>
                    <b>{Math.round((data.health.elapsedMs || 0) / 1000)}s</b>{" "}
                    runtime
                  </span>
                </div>
                {data.health.error ? (
                  <p className="error">{data.health.error}</p>
                ) : null}
              </>
            ) : (
              <p>
                No collector run yet. Install the Apps Script collector and run
                it once.
              </p>
            )}
            <button className="button outline small" onClick={load}>
              Refresh health
            </button>
          </div>
          <div className="coverage">
            <h2>Catalogue coverage</h2>
            {Array.from({ length: 30 }, (_, i) => (
              <div key={i}>
                <b>{i + 1}s</b>
                <span>
                  {data.coverage.find((c: any) => c.bucket === i + 1)?.count ||
                    0}{" "}
                  videos
                </span>
              </div>
            ))}
          </div>
          <section className="reports">
            <h2>Open reports</h2>
            {!data.reports.length ? (
              <p>No open reports.</p>
            ) : (
              data.reports.map((r: any) => (
                <div key={r.id}>
                  <strong>{r.video_id}</strong>
                  <p>{r.reason}</p>
                  <button
                    className="button small"
                    onClick={async () => {
                      await request("/api/admin/block", {
                        videoId: r.video_id,
                        reason: r.reason,
                      });
                      await load();
                    }}
                  >
                    Remove & block video
                  </button>
                  <button
                    className="text-button"
                    onClick={async () => {
                      await request("/api/admin/resolve", { id: r.id });
                      await load();
                    }}
                  >
                    Dismiss report
                  </button>
                </div>
              ))
            )}
          </section>
        </>
      ) : null}
    </>
  );
}
