import { useEffect, useRef, useState } from "react";
import { sfx } from "./sound";
// Rating faces: five little TV mascots, cousins of the two in the logo, going from
// unimpressed to crying with laughter. Drawn as SVG so they match the cartoon style
// on every device instead of depending on the system emoji font.
export const LAUGHS = [
  "Not funny",
  "A little smile",
  "Pretty funny",
  "Big laugh",
  "Hilarious",
] as const;

const INK = "#1d1433",
  SCREEN = "#fff8e1",
  BODY = ["#a59dc0", "#19b3a6", "#ffd23f", "#ff7a2f", "#ff6fae"],
  TONGUE = "#ff6fae";

function Face({ level }: { level: number }) {
  const eyes = (r = 2.6) => (
    <>
      <circle cx="24" cy="33" r={r} fill={INK} />
      <circle cx="40" cy="33" r={r} fill={INK} />
    </>
  );
  const stroke = {
    stroke: INK,
    strokeWidth: 2.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    fill: "none",
  };
  switch (level) {
    case 1: // unimpressed: heavy lids, flat mouth
      return (
        <>
          <path d="M19.5 31.5h9M35.5 31.5h9" {...stroke} />
          <circle cx="25" cy="34" r="1.9" fill={INK} />
          <circle cx="41" cy="34" r="1.9" fill={INK} />
          <path d="M26 43.5h12" {...stroke} />
        </>
      );
    case 2: // polite smile
      return (
        <>
          {eyes()}
          <path d="M25.5 40.5q6.5 5 13 0" {...stroke} />
        </>
      );
    case 3: // open grin
      return (
        <>
          {eyes()}
          <path d="M23 39.5h18q-1.5 9-9 9t-9-9z" fill={INK} />
          <path d="M27.5 46q4.5-3.5 9 0q-4.5 3-9 0z" fill={TONGUE} />
        </>
      );
    case 4: // big laugh: happy squint, wide mouth
      return (
        <>
          <path d="M20 34q4-6 8 0M36 34q4-6 8 0" {...stroke} />
          <path d="M20.5 38.5h23q-1.5 11-11.5 11t-11.5-11z" fill={INK} />
          <path d="M26 46.5q6-4.5 12 0q-6 4-12 0z" fill={TONGUE} />
        </>
      );
    default: // hilarious: screwed-up eyes, tears flying
      return (
        <>
          <path
            d="M19.5 29.5l6.5 3.5-6.5 3.5M44.5 29.5l-6.5 3.5 6.5 3.5"
            {...stroke}
          />
          <path d="M20 39h24q-2 11-12 11t-12-11z" fill={INK} />
          <path d="M25.5 46.5q6.5-5 13 0q-6.5 4.5-13 0z" fill={TONGUE} />
          <path
            d="M13.5 33q-4 5-1 7.5t4.5-2.5zM50.5 33q4 5 1 7.5t-4.5-2.5z"
            fill="#7fd3ff"
            stroke={INK}
            strokeWidth="1.8"
          />
        </>
      );
  }
}

// The shared little TV body; the screen content is passed in.
function TvHead({
  body,
  tilt,
  dim,
  children,
}: {
  body: string;
  tilt?: number;
  dim?: boolean;
  children: React.ReactNode;
}) {
  return (
    <g
      transform={tilt ? `rotate(${tilt} 32 36)` : undefined}
      opacity={dim ? 0.55 : undefined}
    >
      <path
        d="M27 15L19 5M37 15l8-11"
        stroke={INK}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle
        cx="19"
        cy="5"
        r="3.2"
        fill={TONGUE}
        stroke={INK}
        strokeWidth="2"
      />
      <circle
        cx="45"
        cy="4"
        r="3.2"
        fill="#ffd23f"
        stroke={INK}
        strokeWidth="2"
      />
      <path
        d="M24 16a8 6 0 0 1 16 0z"
        fill="#7c4ddb"
        stroke={INK}
        strokeWidth="2"
      />
      <path d="M13 56l-2 6h8l-.5-6zM51 56l2 6h-8l.5-6z" fill={INK} />
      <rect
        x="4"
        y="15"
        width="56"
        height="43"
        rx="13"
        fill={dim ? "#c9c3d9" : body}
        stroke={INK}
        strokeWidth="3"
      />
      <rect
        x="11"
        y="18.5"
        width="26"
        height="2.6"
        rx="1.3"
        fill="#fff"
        opacity=".45"
      />
      <rect x="9.5" y="22" width="45" height="32" rx="9" fill={INK} />
      <rect x="12" y="24.5" width="40" height="27" rx="7" fill={SCREEN} />
      {children}
    </g>
  );
}

export function LaughFace({
  level,
  className = "",
}: {
  level: number;
  className?: string;
}) {
  return (
    <svg
      className={`laugh-face level-${level} ${className}`}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <TvHead body={BODY[level - 1]} tilt={level === 5 ? -8 : undefined}>
        <Face level={level} />
      </TvHead>
    </svg>
  );
}

// A player's own TV mascot: a colour that sticks to them, their initial on screen,
// and a sleepy grey set while they're disconnected.
const PLAYER_COLOURS = [
  "#ff7a2f",
  "#19b3a6",
  "#7c4ddb",
  "#ffd23f",
  "#ff6fae",
  "#7fd3ff",
  "#8de36b",
];
export function playerColour(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PLAYER_COLOURS[h % PLAYER_COLOURS.length];
}
export function PlayerTv({
  id,
  name,
  offline,
}: {
  id: string;
  name: string;
  offline?: boolean;
}) {
  const initial = [...name.trim()][0]?.toUpperCase() || "?";
  return (
    <svg className="player-tv" viewBox="0 0 64 64" aria-hidden="true">
      <TvHead body={playerColour(id)} dim={offline}>
        {offline ? (
          <text x="32" y="44" textAnchor="middle" className="player-tv-zzz">
            zzz
          </text>
        ) : (
          <text
            x="32"
            y="46.5"
            textAnchor="middle"
            className="player-tv-initial"
          >
            {initial}
          </text>
        )}
      </TvHead>
    </svg>
  );
}

// Keys typed into a form field never count as shortcuts.
export function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    !!t?.closest?.("input, textarea, select, [contenteditable=true]")
  );
}

export function RatingFaces({
  mine,
  disabled,
  onRate,
}: {
  mine?: number;
  disabled?: boolean;
  onRate: (score: number) => void;
}) {
  // Press 1–5 to rate while the faces are showing.
  const rate = useRef(onRate);
  rate.current = onRate;
  useEffect(() => {
    if (disabled) return;
    const key = (e: KeyboardEvent) => {
      if (typing(e) || !/^[1-5]$/.test(e.key)) return;
      e.preventDefault();
      sfx("pop");
      rate.current(Number(e.key));
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [disabled]);
  return (
    <div className="rating-buttons" role="group" aria-label="Rate this clip">
      {LAUGHS.map((label, i) => (
        <button
          key={label}
          className={mine === i + 1 ? "selected" : ""}
          disabled={disabled}
          data-sfx="pop"
          onClick={() => onRate(i + 1)}
          aria-label={`${i + 1} of 5: ${label}`}
          aria-keyshortcuts={String(i + 1)}
          title={`${label} (press ${i + 1})`}
          aria-pressed={mine === i + 1}
        >
          <LaughFace level={i + 1} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

// Slides up over the bottom of the picture when voting unlocks, so the page never moves.
export function RateOverlay({
  open,
  mine,
  average,
  onRate,
  crowd = "Room",
}: {
  open: boolean;
  mine?: number;
  average?: number;
  onRate: (score: number) => void;
  /** Who the average belongs to, e.g. "Room" or "Everyone". */
  crowd?: string;
}) {
  // Once rated, the faces fold into a small badge so the clip stays visible.
  const [folded, setFolded] = useState(!!mine);
  useEffect(() => {
    if (open) sfx("ding");
  }, [open]);
  if (!open) return null;
  const chosen = mine ? LAUGHS[mine - 1] : undefined;
  if (folded && chosen)
    return (
      <button
        className="rate-badge"
        data-sfx="tick"
        onClick={() => setFolded(false)}
        aria-label={`You rated it ${chosen}. Change your rating`}
      >
        <LaughFace level={mine!} />
        <span>{chosen}</span>
        {average !== undefined ? (
          <b>
            {crowd} {average.toFixed(1)}
          </b>
        ) : null}
      </button>
    );
  return (
    <div className="screen-overlay rate-overlay">
      <span className="rate-label">
        <strong>How funny?</strong>
        <small>
          {average !== undefined
            ? `${crowd} says ${average.toFixed(1)} / 5`
            : mine
              ? "Change it any time"
              : "Tap a face or press 1–5"}
        </small>
      </span>
      <RatingFaces
        mine={mine}
        onRate={(score) => {
          onRate(score);
          setFolded(true);
        }}
      />
    </div>
  );
}
