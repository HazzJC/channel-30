import { useSyncExternalStore } from "react";

// Cartoon sound effects synthesised with Web Audio, so there are no files to load.
// Browsers keep audio locked until the first tap or key press; sounds requested
// before that are dropped rather than queued up into a burst.
export type Sfx =
  | "click"
  | "tick"
  | "channel"
  | "beep"
  | "go"
  | "ding"
  | "whoosh"
  | "fanfare"
  | "bonk"
  | "boing"
  | "pop"
  | "error";

const KEY = "cc:muted";
let ctx: AudioContext | undefined,
  master: GainNode | undefined,
  noise: AudioBuffer | undefined,
  muted = read();
const listeners = new Set<() => void>();

function read() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function audio() {
  if (ctx) return ctx;
  const Ctor =
    typeof window !== "undefined"
      ? window.AudioContext || (window as any).webkitAudioContext
      : undefined;
  if (!Ctor) return undefined;
  ctx = new Ctor() as AudioContext;
  master = ctx.createGain();
  master.gain.value = 0.32;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

// Unlock on the first gesture, and give every button a soft click.
let installed = false;
export function installSounds() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const unlock = () => {
    const a = audio();
    if (a && a.state === "suspended") void a.resume();
  };
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("keydown", unlock, true);
  document.addEventListener(
    "click",
    (e) => {
      const el = (e.target as Element | null)?.closest?.(
        "button, a[href], [role=button], summary",
      ) as HTMLElement | null;
      if (!el || el.matches(":disabled, [aria-disabled=true]")) return;
      const name = el.dataset.sfx ?? "click";
      if (name !== "none") sfx(name as Sfx);
    },
    true,
  );
}

type Tone = {
  type?: OscillatorType;
  from: number;
  to?: number;
  at?: number;
  dur: number;
  vol?: number;
};
function tone(a: AudioContext, t0: number, o: Tone) {
  const osc = a.createOscillator(),
    g = a.createGain(),
    start = t0 + (o.at || 0),
    end = start + o.dur;
  osc.type = o.type || "sine";
  osc.frequency.setValueAtTime(o.from, start);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, end);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.6, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(g).connect(master!);
  osc.start(start);
  osc.stop(end + 0.02);
}
function hiss(
  a: AudioContext,
  t0: number,
  o: {
    at?: number;
    dur: number;
    from: number;
    to?: number;
    vol?: number;
    q?: number;
  },
) {
  const src = a.createBufferSource(),
    filter = a.createBiquadFilter(),
    g = a.createGain(),
    start = t0 + (o.at || 0),
    end = start + o.dur;
  src.buffer = noise!;
  filter.type = "bandpass";
  filter.Q.value = o.q ?? 1.2;
  filter.frequency.setValueAtTime(o.from, start);
  if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, end);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.5, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  src.connect(filter).connect(g).connect(master!);
  src.start(start, Math.random() * 0.5);
  src.stop(end + 0.02);
}

const SOUNDS: Record<Sfx, (a: AudioContext, t: number) => void> = {
  click: (a, t) => tone(a, t, { from: 720, to: 380, dur: 0.06, vol: 0.35 }),
  tick: (a, t) =>
    tone(a, t, { type: "triangle", from: 1500, dur: 0.03, vol: 0.18 }),
  pop: (a, t) => tone(a, t, { from: 400, to: 1100, dur: 0.09, vol: 0.4 }),
  channel: (a, t) => {
    hiss(a, t, { dur: 0.22, from: 2500, vol: 0.35, q: 0.4 });
    tone(a, t, {
      type: "square",
      from: 160,
      to: 90,
      at: 0.18,
      dur: 0.05,
      vol: 0.2,
    });
  },
  beep: (a, t) =>
    tone(a, t, { type: "square", from: 660, dur: 0.12, vol: 0.22 }),
  go: (a, t) => {
    tone(a, t, { type: "square", from: 990, dur: 0.28, vol: 0.22 });
    tone(a, t, { type: "triangle", from: 1485, dur: 0.28, vol: 0.18 });
  },
  ding: (a, t) => {
    tone(a, t, { from: 1320, dur: 0.7, vol: 0.4 });
    tone(a, t, { from: 1980, dur: 0.45, vol: 0.18 });
  },
  whoosh: (a, t) => hiss(a, t, { dur: 0.32, from: 350, to: 3200, vol: 0.4 }),
  fanfare: (a, t) =>
    [523, 659, 784, 1047].forEach((f, i) =>
      tone(a, t, {
        type: "triangle",
        from: f,
        at: i * 0.12,
        dur: i === 3 ? 0.55 : 0.14,
        vol: 0.4,
      }),
    ),
  bonk: (a, t) => {
    tone(a, t, { from: 210, to: 60, dur: 0.28, vol: 0.9 });
    hiss(a, t, { dur: 0.06, from: 1800, vol: 0.6, q: 2 });
  },
  boing: (a, t) => {
    const osc = a.createOscillator(),
      wob = a.createOscillator(),
      depth = a.createGain(),
      g = a.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.45);
    wob.frequency.value = 14;
    depth.gain.setValueAtTime(60, t);
    depth.gain.exponentialRampToValueAtTime(4, t + 0.45);
    wob.connect(depth).connect(osc.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(g).connect(master!);
    [osc, wob].forEach((o) => {
      o.start(t);
      o.stop(t + 0.52);
    });
  },
  error: (a, t) => {
    tone(a, t, { type: "square", from: 220, dur: 0.12, vol: 0.18 });
    tone(a, t, { type: "square", from: 165, at: 0.13, dur: 0.18, vol: 0.18 });
  },
};

export function sfx(name: Sfx, delay = 0) {
  if (muted) return;
  const a = audio();
  if (!a || a.state !== "running") return;
  try {
    SOUNDS[name]?.(a, a.currentTime + delay);
  } catch {
    /* a missed sound effect never matters */
  }
}

// Try to start audio without a gesture; browsers allow it on sites the person has
// already interacted with. Resolves whether sound is live.
export async function primeAudio() {
  if (muted) return false;
  const a = audio();
  if (!a) return false;
  if (a.state === "suspended")
    await Promise.race([
      a.resume().catch(() => {}),
      new Promise((r) => setTimeout(r, 150)),
    ]);
  return a.state === "running";
}

// Whether audio can play right now (it can't before the first gesture).
export function soundReady() {
  return !muted && ctx?.state === "running";
}

export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    /* the preference just won't persist */
  }
  listeners.forEach((l) => l());
}
export function useMuted() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => muted,
    () => false,
  );
}
