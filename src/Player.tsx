import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Play,
  RotateCcw,
  Volume2,
  AlertCircle,
  Pause,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { TvSet } from "./Brand";
import { sfx } from "./sound";
import { setTheatre, useTheatre } from "./theatre";
import { votingTime, type Video } from "../shared/model";
type Props = {
  video?: Video;
  roundId?: string;
  startAt?: number;
  offset?: number;
  onReady?: () => void;
  onEnded?: () => void;
  onError?: () => void;
  privateView?: boolean;
  /** Buttons mounted on the TV's side panel, such as next channel or theatre mode. */
  controls?: ReactNode;
  /** Start private previews as soon as they load. Defaults to on for private views. */
  autoPlay?: boolean;
  /** Shown over the picture (countdown, rating, ballot) so nothing moves the page. */
  overlay?: ReactNode;
};
// The player switches itself on once this tab has had a tap or click (browsers then
// allow YouTube to start with sound), or after the person switched it on earlier.
const PLAYER_ON = "cc:player";
function canAutostart() {
  try {
    return (
      !!(navigator as any).userActivation?.hasBeenActive ||
      sessionStorage.getItem(PLAYER_ON) === "1"
    );
  } catch {
    return false;
  }
}
// Automatic seeks per round before falling back to the manual resync button.
const AUTO_RESYNCS = 3;
let apiPromise: Promise<void> | undefined;
function youtubeAPI() {
  if ((window as any).YT?.Player) return Promise.resolve();
  if (!apiPromise)
    apiPromise = new Promise((resolve) => {
      (window as any).onYouTubeIframeAPIReady = () => resolve();
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(script);
    });
  return apiPromise;
}
export function Player({
  video,
  roundId,
  startAt,
  offset = 0,
  onReady,
  onEnded,
  onError,
  privateView,
  controls,
  autoPlay = privateView,
  overlay,
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    player = useRef<any>(undefined),
    tv = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onReady, onEnded, onError });
  callbacks.current = { onReady, onEnded, onError };
  const [enabled, setEnabled] = useState(canAutostart),
    [blocked, setBlocked] = useState(false),
    [failed, setFailed] = useState(false),
    [soundBlocked, setSoundBlocked] = useState(false),
    [playing, setPlaying] = useState(false),
    [done, setDone] = useState(false),
    [progress, setProgress] = useState(0),
    [drift, setDrift] = useState(false);
  const start = useRef(0),
    endSent = useRef(false),
    naturalEnd = useRef(false),
    loaded = useRef(false),
    pendingStart = useRef(false),
    resyncs = useRef(0),
    // Which clip and round the player currently holds.
    shown = useRef(""),
    // True while we muted the player because the browser refused sound.
    forcedMute = useRef(false);
  // Where the shared clock says the clip should be right now, in seconds.
  const clock = useRef({ startAt, offset });
  clock.current = { startAt, offset };
  const roomPosition = () =>
    clock.current.startAt
      ? (Date.now() + clock.current.offset - clock.current.startAt) / 1000
      : 0;
  useEffect(() => {
    endSent.current = false;
    naturalEnd.current = false;
    pendingStart.current = false;
    resyncs.current = 0;
    setDone(false);
    setProgress(0);
    setPlaying(false);
    setBlocked(false);
    setFailed(false);
    setSoundBlocked(false);
    setDrift(false);
  }, [video?.id, roundId]);
  useEffect(() => {
    if (!enabled) return;
    try {
      sessionStorage.setItem(PLAYER_ON, "1");
    } catch {
      /* the player just asks again next time */
    }
  }, [enabled]);
  // Start a shared round, jumping ahead if this viewer arrives late so everyone
  // is watching the same moment.
  function kick() {
    const p = player.current;
    if (!p?.playVideo || !loaded.current) {
      pendingStart.current = true;
      return;
    }
    pendingStart.current = false;
    const late = roomPosition();
    if (video && late > 0.4 && late < video.duration - 1)
      p.seekTo?.(late, true);
    p.playVideo();
  }
  useEffect(() => {
    // Cartoon "thunk" on every channel change; decorative, so skipped for reduced motion.
    if (video) sfx("channel");
    const set = tv.current;
    if (
      !video ||
      typeof set?.animate !== "function" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    set.animate(
      [
        { transform: "rotate(0) scale(1)" },
        { transform: "rotate(-2.5deg) scale(1.02)" },
        { transform: "rotate(2deg) scale(0.99)" },
        { transform: "rotate(-1deg)" },
        { transform: "rotate(0) scale(1)" },
      ],
      { duration: 420, easing: "ease-out" },
    );
  }, [video?.id]);
  // Put the current clip into the player. One YouTube player is kept for the whole
  // visit: a fresh player per clip would start muted again whenever YouTube remembered
  // an earlier muted-autoplay fallback, and loses the sound permission on Safari.
  function sync(initial = false) {
    const p = player.current;
    if (!p || !loaded.current || !video || video.demo) return;
    const key = `${video.id}:${roundId || ""}`,
      fresh = shown.current !== key;
    if (!fresh && !initial) return;
    // Keep sound on for each new clip unless the viewer muted it themselves.
    const userMuted = !initial && !forcedMute.current && p.isMuted?.();
    if (!userMuted) {
      p.unMute?.();
      forcedMute.current = false;
      setSoundBlocked(false);
    }
    const autoplay = privateView && autoPlay && !startAt;
    if (fresh) {
      shown.current = key;
      if (autoplay) p.loadVideoById?.(video.id);
      else p.cueVideoById?.(video.id);
    } else if (autoplay && !pendingStart.current) p.playVideo?.();
    if (pendingStart.current) kick();
    callbacks.current.onReady?.();
  }
  const live = useRef({ sync });
  live.current = { sync };
  const real = !!video && !video.demo;
  useEffect(() => {
    if (!real || !enabled) return;
    let disposed = false;
    loaded.current = false;
    void youtubeAPI().then(() => {
      if (disposed || !host.current || !video) return;
      host.current.innerHTML = "";
      const div = document.createElement("div");
      host.current.appendChild(div);
      shown.current = `${video.id}:${roundId || ""}`;
      player.current = new (window as any).YT.Player(div, {
        videoId: video.id,
        width: "100%",
        height: "100%",
        playerVars: { playsinline: 1, origin: location.origin, autoplay: 0 },
        events: {
          onReady: () => {
            loaded.current = true;
            live.current.sync(true);
          },
          onStateChange: (e: any) => {
            if (e.data === 0) naturalEnd.current = true;
            if (e.data === 1) naturalEnd.current = false;
            setPlaying(e.data === 1);
          },
          // Browsers allow muted autoplay, so keep the room in sync and ask for sound.
          onAutoplayBlocked: () => {
            const p = player.current;
            if (p?.mute) {
              p.mute();
              forcedMute.current = true;
              p.playVideo();
              setSoundBlocked(true);
            } else setBlocked(true);
          },
          // Removed, private or not allowed on other sites: tapping won't help.
          onError: () => {
            setFailed(true);
            callbacks.current.onError?.();
          },
        },
      });
    });
    return () => {
      disposed = true;
      loaded.current = false;
      shown.current = "";
      player.current?.destroy();
      player.current = undefined;
    };
  }, [real, enabled]);
  useEffect(() => sync(), [video?.id, roundId]);
  useEffect(() => {
    if (enabled && video?.demo) callbacks.current.onReady?.();
  }, [enabled, video?.id, video?.demo, roundId]);
  useEffect(() => {
    if (enabled && video?.demo && privateView && autoPlay && !startAt) play();
  }, [enabled, video?.id]);
  useEffect(() => {
    if (!enabled || !video || !startAt || done) return;
    const target = startAt - offset;
    const timer = setTimeout(
      () => {
        start.current = Date.now();
        if (video.demo) setPlaying(true);
        else kick();
      },
      Math.max(0, target - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [startAt, offset, enabled, video?.id, video?.demo, roundId]);
  useEffect(() => {
    if (!enabled || !video || (video.demo && !playing)) return;
    const timer = setInterval(() => {
      const elapsed = video.demo
        ? (Date.now() - start.current) / 1000
        : naturalEnd.current
          ? video.duration
          : player.current?.getCurrentTime?.() || 0;
      setProgress(Math.min(1, elapsed / video.duration));
      const threshold = votingTime(video.duration);
      // Check media position, not time since play: buffering must not unlock votes.
      // Also wait for the shared clock, so early manual previews cannot beat the server gate.
      if (
        elapsed >= threshold &&
        (privateView ||
          (startAt && Date.now() + offset >= startAt + threshold * 1000)) &&
        !endSent.current
      ) {
        endSent.current = true;
        setDone(true);
        setDrift(false);
        callbacks.current.onEnded?.();
      }
      if (video.demo && elapsed >= video.duration) setPlaying(false);
    }, 100);
    return () => clearInterval(timer);
  }, [
    enabled,
    playing,
    video?.id,
    video?.duration,
    video?.demo,
    startAt,
    offset,
    privateView,
  ]);
  useEffect(() => {
    if (
      !enabled ||
      !startAt ||
      !video ||
      video.demo ||
      video.duration <= 3 ||
      done
    )
      return;
    const timer = setInterval(() => {
      const elapsed = (Date.now() + offset - startAt) / 1000,
        p = player.current,
        current = p?.getCurrentTime?.();
      if (
        elapsed <= 1 ||
        elapsed >= video.duration - 0.5 ||
        typeof current !== "number"
      )
        return;
      if (Math.abs(elapsed - current) <= 1) return setDrift(false);
      // Quietly catch up while the clip is playing; after a few tries (a viewer who
      // keeps buffering or pausing) hand control back with the resync button.
      if (p.getPlayerState?.() === 1 && resyncs.current < AUTO_RESYNCS) {
        resyncs.current++;
        p.seekTo(elapsed, true);
        setDrift(false);
      } else setDrift(true);
    }, 1000);
    return () => clearInterval(timer);
  }, [enabled, startAt, offset, video?.id, video?.demo, video?.duration, done]);
  function play() {
    setEnabled(true);
    setBlocked(false);
    if (!video) return;
    if (video.demo) {
      setPlaying(true);
      setDone(false);
      endSent.current = false;
      start.current = Date.now();
    } else player.current?.playVideo();
  }
  function replay() {
    endSent.current = false;
    naturalEnd.current = false;
    setDone(false);
    if (video?.demo) {
      start.current = Date.now();
      setPlaying(true);
    } else {
      player.current?.seekTo(0, true);
      player.current?.playVideo();
    }
  }
  // Theatre: the whole TV takes the window, with everything drawn on it (rating
  // faces, countdown, ballot, panel buttons) still working. Esc steps back out.
  const theatre = useTheatre(),
    staged = theatre && !!video;
  useEffect(() => {
    if (!staged) return;
    document.documentElement.classList.add("staged");
    const exit = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTheatre(false);
    };
    addEventListener("keydown", exit);
    return () => {
      document.documentElement.classList.remove("staged");
      removeEventListener("keydown", exit);
    };
  }, [staged]);
  return (
    <div
      className={`player-shell ${video?.demo ? "simulated" : ""} ${playing ? "is-playing" : ""} ${staged ? "staged" : ""}`}
      style={{ "--turn": `${Math.round(progress * 300)}deg` } as CSSProperties}
    >
      <TvSet
        tvRef={tv}
        panel={
          <>
            <span className="channel-readout" key={video?.id || "standby"}>
              <i className="tv-led" />
              {privateView ? "SOLO" : "CH 30"}
            </span>
            <span className="bucket-readout">
              {video ? `${String(video.bucket).padStart(2, "0")}s` : "--s"}
            </span>
            {controls}
            {video ? (
              <button
                className="tv-control"
                aria-pressed={staged}
                onClick={() => setTheatre(!staged)}
                aria-label="Theatre mode"
                data-sfx="whoosh"
                title={staged ? "Leave theatre mode (Esc)" : "Theatre mode"}
              >
                {staged ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                <span>THEATRE</span>
              </button>
            ) : null}
          </>
        }
        console={
          <div className="player-bottom">
            <span className="sound-note">
              <Volume2 size={15} />
              {video?.demo ? "Demo audio off" : "Sound & captions in player"}
            </span>
            <div className="mini-progress">
              <i style={{ width: `${progress * 100}%` }} />
            </div>
            <span className="time-readout">
              {video
                ? `${Math.floor(progress * video.duration)} / ${video.duration}s`
                : "0 / 30s"}
            </span>
            {privateView && video ? (
              <button
                className="tv-button"
                disabled={!enabled}
                onClick={
                  playing
                    ? () => {
                        player.current?.pauseVideo();
                        setPlaying(false);
                      }
                    : done
                      ? replay
                      : play
                }
                aria-label={playing ? "Pause" : "Replay"}
              >
                {playing ? <Pause size={16} /> : <RotateCcw size={16} />}
              </button>
            ) : null}
          </div>
        }
      >
        {!video ? (
          <div className="idle-screen">
            <div className="test-bars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <span className="tv-face" aria-hidden="true">
              <i />
              <i />
              <b />
            </span>
            <span className="standby-title">PLEASE STAND BY!</span>
            <p>Your next questionable viewing decision awaits.</p>
          </div>
        ) : video.demo ? (
          <div
            className={`demo-scene scene-${video.bucket % 4} ${playing ? "moving" : ""}`}
          >
            <span className="demo-watermark">SIMULATED CLIP · LOCAL DEMO</span>
            <div className="scene-cloud c1" />
            <div className="scene-cloud c2" />
            <div className="scene-floor" />
            <div className="bird">
              <div className="bird-body" />
              <div className="bird-eye" />
              <div className="bird-beak" />
              <div className="bird-leg l1" />
              <div className="bird-leg l2" />
              <div className="bird-wing" />
            </div>
            <div className="scene-snack">✦</div>
            <div className="demo-caption">
              {playing
                ? "“I have absolutely got this.”"
                : done
                  ? "…probably."
                  : video.title}
            </div>
            {!enabled ? (
              <button
                className="play-circle"
                onClick={() => {
                  setEnabled(true);
                  if (privateView) play();
                }}
                aria-label="Enable video player"
              >
                <Play fill="currentColor" size={30} />
              </button>
            ) : privateView && !playing && !startAt ? (
              <button
                className="play-circle"
                onClick={play}
                aria-label="Play sample clip"
              >
                <Play fill="currentColor" size={30} />
              </button>
            ) : null}
          </div>
        ) : (
          <div className="youtube-container" ref={host} />
        )}
        {video && !video.demo && !enabled ? (
          <div className="enable-screen">
            <span className="play-circle static" aria-hidden="true">
              <Play fill="currentColor" size={30} />
            </span>
            <h3>Ready when you are!</h3>
            <p>Switch on the YouTube player to watch with sound.</p>
            <button className="button coral" onClick={() => setEnabled(true)}>
              Switch it on
            </button>
          </div>
        ) : null}
        {soundBlocked ? (
          <button
            className="sound-chip"
            data-sfx="pop"
            onClick={() => {
              player.current?.unMute?.();
              forcedMute.current = false;
              setSoundBlocked(false);
            }}
          >
            <Volume2 size={16} /> Tap for sound
          </button>
        ) : null}
        {overlay}
        {failed ? (
          <div className="player-notice failed" role="status">
            <AlertCircle size={18} /> This clip won’t play here. It may have
            been removed or blocked from other sites.
          </div>
        ) : blocked ? (
          <div className="player-notice">
            <AlertCircle size={18} /> Playback needs your attention.{" "}
            <button onClick={play}>Tap to play</button>
          </div>
        ) : null}
      </TvSet>
      {staged && video ? (
        <div className="stage-caption">
          <span>
            <strong>{video.title}</strong>
            <small>
              {video.creator} · {video.duration}s
            </small>
          </span>
          <button
            className="stage-exit"
            data-sfx="whoosh"
            onClick={() => setTheatre(false)}
          >
            <Minimize2 size={15} /> Leave theatre <kbd>Esc</kbd>
          </button>
        </div>
      ) : null}
      {!privateView && video ? (
        <p className="playback-hint" aria-live="polite">
          {done
            ? "Viewing threshold reached · waiting for the room if needed."
            : `Voting unlocks at ${Number(votingTime(video.duration).toFixed(1))}s. ${video.duration <= 2 ? "Tiny clips play in full." : "You can leave the outro playing."}`}
        </p>
      ) : null}
      {drift && video && video.duration > 3 ? (
        <button
          className="resync"
          onClick={() => {
            player.current?.seekTo(Math.max(0, roomPosition()), true);
            player.current?.playVideo?.();
            setDrift(false);
          }}
        >
          Resync to room
        </button>
      ) : null}
    </div>
  );
}
