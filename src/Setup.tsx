import { useEffect, useRef, useState } from "react";
import {
  X,
  Shuffle,
  Link as LinkIcon,
  ArrowUpRight,
  Users,
  Check,
} from "lucide-react";
import { DEFAULT_SETTINGS, ruleLabel, type Settings } from "../shared/model";
import { authed, createRoom, navigate, request } from "./api";
export function Challenge({ onToken }: { onToken: (token: string) => void }) {
  const div = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = import.meta.env.VITE_TURNSTILE_SITE_KEY;
    if (!key) return;
    let id: string;
    let cancelled = false;
    const render = () => {
      if (cancelled || !div.current) return;
      id = (window as any).turnstile.render(div.current, {
        sitekey: key,
        callback: onToken,
      });
    };
    if ((window as any).turnstile) render();
    else {
      const s = document.createElement("script");
      s.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.onload = render;
      document.head.appendChild(s);
    }
    return () => {
      cancelled = true;
      if (id) (window as any).turnstile?.remove(id);
    };
  }, [onToken]);
  return <div ref={div} />;
}
export function RoomSetup({
  onClose,
  mode = "tournament",
}: {
  onClose: () => void;
  mode?: "browse" | "tournament";
}) {
  const [settings, setSettings] = useState<Settings>({
    ...DEFAULT_SETTINGS,
    mode,
  });
  const [name, setName] = useState(localStorage.getItem("c30:name") || "");
  const [capacity, setCapacity] = useState<number>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [token, setToken] = useState("");
  const r = settings.rule;
  const shortage =
    mode === "tournament" &&
    settings.format === "hand" &&
    capacity !== undefined &&
    capacity < settings.maxPlayers * 10;
  useEffect(() => {
    let alive = true;
    const query = new URLSearchParams({
      kind: r.kind,
      min: String(r.min),
      max: String(r.max),
      language: settings.language,
    });
    request<{ count: number }>(`/api/capacity?${query}`)
      .then((v) => {
        if (alive) setCapacity(v.count);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [r.kind, r.min, r.max, settings.language]);
  async function create() {
    setBusy(true);
    setError("");
    try {
      localStorage.setItem("c30:name", name.trim() || "Guest");
      const room = await createRoom(name.trim() || "Guest", settings, token);
      navigate(`room/${room.id}`);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal setup-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="close"
          onClick={onClose}
          aria-label="Close room setup"
        >
          <X />
        </button>
        <span className={`sticker-tag ${mode === "browse" ? "teal" : ""}`}>
          {mode === "browse" ? "MAKE IT A WATCHPARTY" : "SET UP A CLASH"}
        </span>
        <h2 id="setup-title">
          Your friends.
          <br />
          Your rules.
        </h2>
        <p>Short clips. Strong opinions. One room.</p>
        <label>
          Your nickname
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={24}
            placeholder="What should we call you?"
          />
        </label>
        {mode === "tournament" ? (
          <div className="format-options">
            <button
              className={settings.format === "hand" ? "selected" : ""}
              onClick={() => setSettings({ ...settings, format: "hand" })}
            >
              <Shuffle />
              <strong>Deal me ten</strong>
              <small>Your own private random hand.</small>
              {settings.format === "hand" ? <Check size={16} /> : null}
            </button>
            <button
              className={settings.format === "favourite" ? "selected" : ""}
              onClick={() => setSettings({ ...settings, format: "favourite" })}
            >
              <LinkIcon />
              <strong>Bring a favourite</strong>
              <small>Find it. Link it. Back it.</small>
              {settings.format === "favourite" ? <Check size={16} /> : null}
            </button>
          </div>
        ) : null}
        <div className="form-row">
          <label>
            Length rule
            <select
              value={r.kind}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  rule: { kind: e.target.value as any, min: 1, max: r.max },
                })
              }
            >
              <option value="max">Up to a limit</option>
              <option value="range">Between two lengths</option>
              <option value="exact">Exact rounded bucket</option>
            </select>
          </label>
          {r.kind === "range" ? (
            <label>
              From
              <input
                type="number"
                min={1}
                max={r.max}
                value={r.min}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    rule: { ...r, min: Number(e.target.value) },
                  })
                }
              />
            </label>
          ) : null}
          <label>
            {r.kind === "range" ? "To" : "Seconds"}
            <input
              type="number"
              min={r.min}
              max={30}
              value={r.max}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  rule: { ...r, max: Number(e.target.value) },
                })
              }
            />
          </label>
        </div>
        <div className="form-row">
          <label>
            Room size
            <select
              value={settings.maxPlayers}
              onChange={(e) =>
                setSettings({ ...settings, maxPlayers: Number(e.target.value) })
              }
            >
              {Array.from({ length: 15 }, (_, i) => (
                <option key={i} value={i + 2}>
                  {i + 2} people
                </option>
              ))}
            </select>
          </label>
          <label>
            Discovery
            <select
              value={settings.language}
              onChange={(e) =>
                setSettings({ ...settings, language: e.target.value as any })
              }
            >
              <option value="english">English & unknown language</option>
              <option value="any">All languages</option>
            </select>
          </label>
        </div>
        <div className="capacity-note">
          <Users size={18} />
          <span>
            <strong>
              {capacity === undefined
                ? "Checking catalogue…"
                : `${capacity} eligible videos · ${ruleLabel(r)}`}
            </strong>
            <small>
              {mode === "browse"
                ? "Invite your friends. Watch and rate the same clip together."
                : settings.format === "hand"
                  ? `Ten unique videos per player. Currently supports ${Math.min(16, Math.floor((capacity || 0) / 10))} players.`
                  : "Each player picks one eligible contender."}
            </small>
          </span>
        </div>
        {shortage ? (
          <p className="error" role="status">
            Need {settings.maxPlayers * 10} videos for this room size. Choose
            fewer people, broader lengths, or Bring a favourite.
          </p>
        ) : null}
        <Challenge onToken={setToken} />
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button
          className="button coral full"
          onClick={create}
          disabled={busy || capacity === undefined || shortage}
        >
          {busy
            ? "Creating…"
            : mode === "browse"
              ? "Create room"
              : "Create my Clash"}
          <ArrowUpRight size={18} />
        </button>
        <small className="muted">
          No account needed. Invite people after creating your room.
        </small>
      </section>
    </div>
  );
}
export function JoinRoom({
  id,
  onJoined,
}: {
  id: string;
  onJoined: () => void;
}) {
  const [name, setName] = useState(localStorage.getItem("c30:name") || ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState("");
  async function join() {
    setBusy(true);
    try {
      localStorage.setItem("c30:name", name || "Guest");
      await authed(`/api/rooms/${id}/join`, { name: name || "Guest" }, token);
      onJoined();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="join-panel">
      <span className="sticker-tag">ROOM {id.toUpperCase()}</span>
      <h1>You’re invited!</h1>
      <p>Bring a nickname. We’ll bring the clips.</p>
      <label>
        Your nickname
        <input
          autoFocus
          maxLength={24}
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void join();
          }}
        />
      </label>
      <Challenge onToken={setToken} />
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="button coral" disabled={busy} onClick={join}>
        {busy ? "Joining…" : "Join the room"}
        <ArrowUpRight size={18} />
      </button>
    </section>
  );
}
