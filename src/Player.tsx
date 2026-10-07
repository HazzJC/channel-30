import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Play, RotateCcw, Volume2, AlertCircle, Pause } from "lucide-react";
import { TvSet } from "./Brand";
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
};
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
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    player = useRef<any>(undefined),
    tv = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onReady, onEnded, onError });
  callbacks.current = { onReady, onEnded, onError };
  const [enabled, setEnabled] = useState(false),
    [blocked, setBlocked] = useState(false),
    [playing, setPlaying] = useState(false),
    [done, setDone] = useState(false),
    [progress, setProgress] = useState(0),
    [drift, setDrift] = useState(false);
  const start = useRef(0),
    endSent = useRef(false),
    naturalEnd = useRef(false);
  useEffect(() => {
    endSent.current = false;
    naturalEnd.current = false;
    setDone(false);
    setProgress(0);
    setPlaying(false);
    setBlocked(false);
  }, [video?.id, roundId]);
  useEffect(() => {
    // Cartoon "thunk" on every channel change; decorative, so skipped for reduced motion.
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
  useEffect(() => {
    if (!video || video.demo || !enabled) return;
    let disposed = false;
    void youtubeAPI().then(() => {
      if (disposed || !host.current) return;
      host.current.innerHTML = "";
      const div = document.createElement("div");
      host.current.appendChild(div);
      player.current = new (window as any).YT.Player(div, {
        videoId: video.id,
        width: "100%",
        height: "100%",
        playerVars: { playsinline: 1, origin: location.origin, autoplay: 0 },
        events: {
          onReady: () => callbacks.current.onReady?.(),
          onStateChange: (e: any) => {
            if (e.data === 0) naturalEnd.current = true;
            if (e.data === 1) naturalEnd.current = false;
            setPlaying(e.data === 1);
          },
          onAutoplayBlocked: () => setBlocked(true),
          onError: () => {
            setBlocked(true);
            callbacks.current.onError?.();
          },
        },
      });
    });
    return () => {
      disposed = true;
      player.current?.destroy();
      player.current = undefined;
    };
  }, [video?.id, video?.demo, enabled, roundId]);
  useEffect(() => {
    if (enabled && video?.demo) callbacks.current.onReady?.();
  }, [enabled, video?.id, video?.demo, roundId]);
  useEffect(() => {
    if (!enabled || !video || !startAt || done) return;
    const target = startAt - offset;
    const timer = setTimeout(
      () => {
        start.current = Date.now();
        if (video.demo) setPlaying(true);
        else {
          player.current?.playVideo();
          const late = (Date.now() - target) / 1000;
          if (video.duration > 3 && late > 1) setDrift(true);
        }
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
        current = player.current?.getCurrentTime?.();
      if (
        elapsed > 1 &&
        elapsed < video.duration &&
        typeof current === "number"
      )
        setDrift(Math.abs(elapsed - current) > 1);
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
  return (
    <div
      className={`player-shell ${video?.demo ? "simulated" : ""} ${playing ? "is-playing" : ""}`}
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
        {blocked ? (
          <div className="player-notice">
            <AlertCircle size={18} /> Playback needs your attention.{" "}
            <button onClick={play}>Tap to play</button>
          </div>
        ) : null}
      </TvSet>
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
            player.current?.seekTo(
              Math.max(
                0,
                (Date.now() + offset - (startAt || Date.now())) / 1000,
              ),
              true,
            );
            setDrift(false);
          }}
        >
          Resync to room
        </button>
      ) : null}
    </div>
  );
}
