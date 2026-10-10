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
  // Warmth comes from the chain: everything is rounded off by a low-pass filter
  // and sits in a small, soft room echo.
  master = ctx.createGain();
  master.gain.value = 0.3;
  const soften = ctx.createBiquadFilter();
  soften.type = "lowpass";
  soften.frequency.value = 2600;
  soften.Q.value = 0.5;
  const echo = ctx.createDelay(0.5),
    feedback = ctx.createGain(),
    wet = ctx.createGain(),
    damp = ctx.createBiquadFilter();
  echo.delayTime.value = 0.085;
  feedback.gain.value = 0.22;
  wet.gain.value = 0.16;
  damp.type = "lowpass";
  damp.frequency.value = 1400;
  master.connect(soften);
  soften.connect(ctx.destination);
  soften.connect(echo);
  echo.connect(damp).connect(feedback).connect(echo);
  damp.connect(wet).connect(ctx.destination);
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
  attack?: number;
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
  g.gain.exponentialRampToValueAtTime(
    o.vol ?? 0.4,
    start + (o.attack ?? 0.012),
  );
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(g).connect(master!);
  osc.start(start);
  osc.stop(end + 0.02);
}
// A soft mallet note: a sine with a quiet octave-below body, like a marimba bar.
function mallet(
  a: AudioContext,
  t0: number,
  f: number,
  at = 0,
  dur = 0.35,
  vol = 0.3,
) {
  tone(a, t0, { from: f, at, dur, vol, attack: 0.008 });
  tone(a, t0, {
    from: f / 2,
    at,
    dur: dur * 0.8,
    vol: vol * 0.35,
    attack: 0.01,
  });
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
    attack?: number;
  },
) {
  const src = a.createBufferSource(),
    filter = a.createBiquadFilter(),
    g = a.createGain(),
    start = t0 + (o.at || 0),
    end = start + o.dur;
  src.buffer = noise!;
  filter.type = "lowpass";
  filter.Q.value = o.q ?? 0.7;
  filter.frequency.setValueAtTime(o.from, start);
  if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, end);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(
    o.vol ?? 0.25,
    start + (o.attack ?? 0.03),
  );
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  src.connect(filter).connect(g).connect(master!);
  src.start(start, Math.random() * 0.5);
  src.stop(end + 0.02);
}

const SOUNDS: Record<Sfx, (a: AudioContext, t: number) => void> = {
  // A small wooden "bloop" rather than a sharp click.
  click: (a, t) =>
    tone(a, t, { from: 480, to: 300, dur: 0.08, vol: 0.2, attack: 0.006 }),
  tick: (a, t) =>
    tone(a, t, { from: 820, dur: 0.04, vol: 0.08, attack: 0.004 }),
  pop: (a, t) => tone(a, t, { from: 330, to: 620, dur: 0.12, vol: 0.24 }),
  channel: (a, t) => {
    hiss(a, t, { dur: 0.2, from: 1300, to: 600, vol: 0.14 });
    tone(a, t, { from: 130, to: 75, at: 0.15, dur: 0.12, vol: 0.22 });
  },
  beep: (a, t) => mallet(a, t, 523, 0, 0.3, 0.26),
  go: (a, t) =>
    [523, 659, 784].forEach((f, i) => mallet(a, t, f, i * 0.025, 0.55, 0.18)),
  ding: (a, t) => {
    tone(a, t, { from: 784, dur: 1.1, vol: 0.26, attack: 0.006 });
    tone(a, t, { from: 1568, dur: 0.5, vol: 0.05, attack: 0.006 });
  },
  whoosh: (a, t) =>
    hiss(a, t, { dur: 0.45, from: 400, to: 1800, vol: 0.8, attack: 0.16 }),
  fanfare: (a, t) =>
    [392, 494, 587, 784].forEach((f, i) =>
      mallet(a, t, f, i * 0.13, i === 3 ? 0.9 : 0.26, 0.24),
    ),
  bonk: (a, t) => {
    tone(a, t, { from: 170, to: 55, dur: 0.32, vol: 0.5, attack: 0.005 });
    hiss(a, t, { dur: 0.05, from: 900, vol: 0.18, attack: 0.004 });
  },
  boing: (a, t) => {
    const osc = a.createOscillator(),
      wob = a.createOscillator(),
      depth = a.createGain(),
      g = a.createGain();
    osc.frequency.setValueAtTime(200, t);
    osc.frequency.exponentialRampToValueAtTime(400, t + 0.5);
    wob.frequency.value = 11;
    depth.gain.setValueAtTime(36, t);
    depth.gain.exponentialRampToValueAtTime(3, t + 0.5);
    wob.connect(depth).connect(osc.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    osc.connect(g).connect(master!);
    [osc, wob].forEach((o) => {
      o.start(t);
      o.stop(t + 0.57);
    });
  },
  // A gentle "uh-oh" instead of a buzzer.
  error: (a, t) => {
    mallet(a, t, 392, 0, 0.22, 0.22);
    mallet(a, t, 311, 0.16, 0.34, 0.22);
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
