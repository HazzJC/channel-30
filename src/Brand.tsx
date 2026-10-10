import { useEffect, useId, useState, type ReactNode, type Ref } from "react";
import { primeAudio, sfx } from "./sound";

// Comic "POW" starburst: alternating outer/inner radii, with a fixed wobble so it looks hand-cut.
const WOBBLE = [1, 0.9, 1.06, 0.94, 1.1, 0.88, 1.03, 0.96, 1.07];
export function burstPoints(
  spikes: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  inner = 0.78,
) {
  return Array.from({ length: spikes * 2 }, (_, i) => {
    const angle = (Math.PI * i) / spikes - Math.PI / 2,
      r = i % 2 ? inner : WOBBLE[(i / 2) % WOBBLE.length];
    return `${(cx + Math.cos(angle) * rx * r).toFixed(1)},${(cy + Math.sin(angle) * ry * r).toFixed(1)}`;
  }).join(" ");
}

// Logo colours mirror the CSS tokens; SVG presentation attributes can't read var().
const INK = "#1d1433",
  PAPER = "#fffdf5",
  BUTTER = "#ffd23f",
  PINK = "#ff6fae",
  GRAPE = "#7c4ddb",
  SCREEN = "#eafaff";
const IMPACT = burstPoints(16, 220, 72, 84, 70, 0.58);
const WORD = "CLIP CLASH!";

// One cartoon CRT fighter, drawn facing right; the right-hand fighter is mirrored.
function Fighter({ side, body }: { side: "left" | "right"; body: string }) {
  return (
    <g className={`logo-fighter ${side}`}>
      <g
        transform={
          side === "left"
            ? "translate(88 20) rotate(8 66 90)"
            : "translate(352 20) scale(-1 1) rotate(8 66 90)"
        }
      >
        <path
          d="M52 46 L30 12 M72 46 L94 8"
          stroke={INK}
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle
          cx="30"
          cy="12"
          r="7.5"
          fill={PINK}
          stroke={INK}
          strokeWidth="4"
        />
        <circle
          cx="94"
          cy="8"
          r="7.5"
          fill={BUTTER}
          stroke={INK}
          strokeWidth="4"
        />
        <path
          d="M42 48 a20 15 0 0 1 40 0 z"
          fill={GRAPE}
          stroke={INK}
          strokeWidth="4"
        />
        <path
          d="M26 128 l-6 16 h22 l-1 -16z M100 128 l1 16 h22 l-6 -16z"
          fill={INK}
        />
        <rect
          x="6"
          y="44"
          width="120"
          height="92"
          rx="24"
          fill={body}
          stroke={INK}
          strokeWidth="5"
        />
        <rect
          x="20"
          y="50"
          width="62"
          height="6"
          rx="3"
          fill="#fff"
          opacity=".45"
        />
        <rect x="15" y="58" width="85" height="68" rx="17" fill={INK} />
        <rect x="21" y="64" width="73" height="56" rx="13" fill={SCREEN} />
        <path
          d="M33 77 L51 83 M64 83 L82 77"
          stroke={INK}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <g className="logo-eyes">
          <ellipse
            cx="44"
            cy="93"
            rx="8"
            ry="8.5"
            fill="#fff"
            stroke={INK}
            strokeWidth="3"
          />
          <ellipse
            cx="71"
            cy="93"
            rx="8"
            ry="8.5"
            fill="#fff"
            stroke={INK}
            strokeWidth="3"
          />
          <circle cx="48" cy="94.5" r="4" fill={INK} />
          <circle cx="75" cy="94.5" r="4" fill={INK} />
        </g>
        <rect
          x="45"
          y="104"
          width="27"
          height="10"
          rx="5"
          fill="#fff"
          stroke={INK}
          strokeWidth="3"
        />
        <path d="M54 104v10M63 104v10" stroke={INK} strokeWidth="2.5" />
        <circle
          cx="113"
          cy="74"
          r="8"
          fill={PAPER}
          stroke={INK}
          strokeWidth="3.5"
        />
        <path
          d="M113 68v5"
          stroke={INK}
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle
          cx="113"
          cy="96"
          r="5.5"
          fill={BUTTER}
          stroke={INK}
          strokeWidth="3"
        />
        <path
          d="M106 110h14M106 116h14M106 122h14"
          stroke={INK}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}

// "Bonk!": two TV fighters headbutting over an arched, extruded wordmark.
export function Logo({ className = "" }: { className?: string }) {
  // Several logos share a page (header, footer, intro), so defs need unique ids.
  const id = useId().replace(/[^\w-]/g, "");
  const arc = `${id}-arc`;
  const word = (offset = 0) => (
    <text transform={offset ? `translate(${offset} ${offset})` : undefined}>
      <textPath href={`#${arc}`} startOffset="50%" textAnchor="middle">
        {WORD}
      </textPath>
    </text>
  );
  return (
    <svg
      className={`logo-bonk ${className}`}
      viewBox="0 0 440 284"
      role="img"
      aria-label="Clip Clash"
    >
      <defs>
        <linearGradient id={`${id}-clip`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffab6e" />
          <stop offset=".55" stopColor="#ff7a2f" />
        </linearGradient>
        <linearGradient id={`${id}-clash`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#66e0d4" />
          <stop offset=".55" stopColor="#19b3a6" />
        </linearGradient>
        <path id={arc} d="M24 252 Q220 196 416 252" fill="none" />
      </defs>
      <g
        className="logo-speed"
        stroke={INK}
        strokeWidth="5"
        strokeLinecap="round"
      >
        <path d="M30 86h24 M20 106h32 M30 126h22" />
        <path d="M386 86h24 M388 106h32 M388 126h22" />
      </g>
      <g className="logo-impact">
        <polygon
          points={IMPACT}
          fill={BUTTER}
          stroke={INK}
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <path
          d="M150 14l12 12 M290 14l-12 12 M220 -14v10"
          stroke={INK}
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
      <Fighter side="left" body="#ff7a2f" />
      <Fighter side="right" body="#19b3a6" />
      <g className="logo-impact">
        <path
          d="M220 60 L226 76 L242 82 L226 88 L220 104 L214 88 L198 82 L214 76 Z"
          fill="#fff"
          stroke={INK}
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
      </g>
      <g className="logo-word">
        <g fill={INK} stroke={INK} strokeWidth="10" strokeLinejoin="round">
          {word(2)}
          {word(4)}
          {word(6)}
          {word(8)}
        </g>
        <text
          stroke={INK}
          strokeWidth="10"
          strokeLinejoin="round"
          paintOrder="stroke fill"
        >
          <textPath href={`#${arc}`} startOffset="50%" textAnchor="middle">
            <tspan fill={`url(#${id}-clip)`}>CLIP</tspan>{" "}
            <tspan fill={`url(#${id}-clash)`}>CLASH!</tspan>
          </textPath>
        </text>
      </g>
    </svg>
  );
}

// Plays the logo big, once per browser session, when someone lands on the home page.
export function LogoIntro() {
  const [show, setShow] = useState(() => {
    try {
      return (
        !sessionStorage.getItem("cc:intro") &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!show) return;
    try {
      sessionStorage.setItem("cc:intro", "1");
    } catch {
      /* the intro simply replays next time */
    }
    const skip = () => setShow(false),
      timer = setTimeout(skip, 2500);
    // Sound only plays if the browser lets this site start audio before a tap.
    const cues: ReturnType<typeof setTimeout>[] = [];
    let live = true;
    void primeAudio().then((ok) => {
      if (!ok || !live) return;
      const cue = [
        ["whoosh", 50],
        ["bonk", 580],
        ["boing", 860],
        ["whoosh", 1950],
      ] as const;
      for (const [name, at] of cue) cues.push(setTimeout(() => sfx(name), at));
    });
    window.addEventListener("keydown", skip);
    // Clicking through to another page shouldn't leave the intro playing over it.
    window.addEventListener("hashchange", skip);
    return () => {
      live = false;
      cues.forEach(clearTimeout);
      clearTimeout(timer);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("hashchange", skip);
    };
  }, [show]);
  if (!show) return null;
  return (
    <div
      className="logo-intro"
      aria-hidden="true"
      onClick={() => setShow(false)}
    >
      <Logo className="intro" />
    </div>
  );
}

export function Burst({
  children,
  className = "",
  spikes = 12,
}: {
  children?: ReactNode;
  className?: string;
  spikes?: number;
}) {
  return (
    <span className={`burst ${className}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <polygon points={burstPoints(spikes, 50, 50, 47, 47, 0.72)} />
      </svg>
      <span>{children}</span>
    </span>
  );
}

// The chunky cartoon CRT. Screen content is passed in; decorative parts stay outside the screen.
export function TvSet({
  children,
  panel,
  console: controls,
  className = "",
  tvRef,
}: {
  children: ReactNode;
  panel?: ReactNode;
  console?: ReactNode;
  className?: string;
  tvRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div className={`tv ${className}`} ref={tvRef}>
      <div className="tv-antenna" aria-hidden="true">
        <i />
        <i />
      </div>
      <div className="tv-cabinet">
        <div className="tv-front">
          <div className="tv-bezel">
            <div className="screen">{children}</div>
          </div>
          {controls}
        </div>
        <div className="tv-panel">
          {panel}
          <span className="tv-knob big" aria-hidden="true" />
          <span className="tv-knob" aria-hidden="true" />
          <span className="tv-grille" aria-hidden="true" />
        </div>
      </div>
      <div className="tv-feet" aria-hidden="true">
        <i />
        <i />
      </div>
    </div>
  );
}
