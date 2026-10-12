import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Swords,
  Tv,
  Trophy,
  Users,
  X,
  Info,
  ListVideo,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ClashHome, Discover, Leaderboard } from "./Catalogue";
import { RoomSetup } from "./Setup";
import { Room } from "./Room";
import { Arrivals } from "./Arrivals";
import { About } from "./About";
import { Admin } from "./Admin";
import { authed, navigate, request } from "./api";
import { Logo, LogoIntro } from "./Brand";
import { setMuted, sfx, useMuted } from "./sound";
import { setTheme, useTheme } from "./themeMode";
// "tournament" was the old home of the knockout; keep old links working.
const currentRoute = () => {
  const hash = location.hash.slice(1);
  if (hash === "review") return "new"; // the old Fresh batch link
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
        <a
          className="logo"
          href="#clash"
          aria-label="Clip Clash home"
          data-sfx="bonk"
        >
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
          <a className={route === "new" ? "active" : ""} href="#new">
            <ListVideo size={17} />
            New arrivals
          </a>
        </nav>
        <div className="header-actions">
          <LightSwitch />
          <SoundToggle />
          <button
            className="button outline small"
            onClick={() => setJoinOpen(true)}
          >
            Join a room
            <ArrowUpRight size={16} />
          </button>
        </div>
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
        ) : route === "new" ? (
          <Arrivals />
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
          <a href="#new">New arrivals</a>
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
                  A single exact length rounds each video’s duration. A range
                  uses the reported duration before rounding.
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

function SoundToggle() {
  const muted = useMuted();
  return (
    <button
      className="sound-toggle"
      data-sfx="none"
      aria-pressed={!muted}
      aria-label={muted ? "Turn sound effects on" : "Turn sound effects off"}
      title={muted ? "Sound effects off" : "Sound effects on"}
      onClick={() => {
        setMuted(!muted);
        if (muted) sfx("pop");
      }}
    >
      {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
    </button>
  );
}

// Dark mode as an actual light switch: flip it down to turn the lights off.
function LightSwitch() {
  const on = useTheme() === "light";
  return (
    <button
      className="light-switch"
      role="switch"
      aria-checked={on}
      aria-label="Lights"
      title={on ? "Turn the lights off (dark mode)" : "Turn the lights on"}
      onClick={() => setTheme(on ? "dark" : "light")}
    >
      <span className="switch-plate" aria-hidden="true">
        <i className="switch-rocker" />
      </span>
      <span className="switch-label" aria-hidden="true">
        <small>Lights</small>
        {on ? "On" : "Off"}
      </span>
    </button>
  );
}
