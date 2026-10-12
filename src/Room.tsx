import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Crown,
  Link as LinkIcon,
  Maximize2,
  RotateCcw,
  Shuffle,
  SkipForward,
  Trophy,
  Users,
  Wifi,
  Settings2,
  Tv,
  ThumbsDown,
} from "lucide-react";
import { authed, request } from "./api";
import { revealPlayer } from "./presentation";
import { ruleLabel, type LengthRule, type Video } from "../shared/model";
import { LengthRange } from "./LengthRange";
import { useRoom } from "./useRoom";
import { Burst } from "./Brand";
import { sfx } from "./sound";
import { PlayerTv, RateOverlay } from "./Faces";
import { JoinRoom } from "./Setup";
import { Player } from "./Player";
import { Submit, Report } from "./Catalogue";
const GONE = /room not found|room has expired/i;
function RoomGone({ reason }: { reason: string }) {
  const expired = /expired/i.test(reason);
  return (
    <section className="join-panel">
      <span className="sticker-tag">OFF AIR</span>
      <h1>{expired ? "This room has closed." : "We can’t find that room."}</h1>
      <p>
        {expired
          ? "Rooms close two hours after everyone leaves, or after a day without activity. Start a fresh one and send a new link."
          : "The invite link may be mistyped or very old. Check the code with whoever sent it, or start your own."}
      </p>
      <div className="lobby-actions">
        <a className="button coral" href="#clash">
          Start a Clash <ArrowUpRight size={18} />
        </a>
        <a className="button outline" href="#discover">
          Surf clips
        </a>
      </div>
    </section>
  );
}
export function Room({ id }: { id: string }) {
  const [joined, setJoined] = useState(
    sessionStorage.getItem(`c30:joined:${id}`) === "1",
  );
  const [checked, setChecked] = useState(joined),
    [gone, setGone] = useState("");
  useEffect(() => {
    if (joined) return;
    let alive = true;
    authed(`/api/rooms/${id}/snapshot`)
      .then(() => {
        if (alive) {
          setJoined(true);
          sessionStorage.setItem(`c30:joined:${id}`, "1");
        }
      })
      .catch((e: Error) => {
        // An old or mistyped link: say so now, not after asking for a nickname.
        if (alive && GONE.test(e.message)) setGone(e.message);
      })
      .finally(() => {
        if (alive) setChecked(true);
      });
    return () => {
      alive = false;
    };
  }, [id, joined]);
  if (gone) return <RoomGone reason={gone} />;
  if (!checked)
    return (
      <div className="loading">
        <Tv size={24} />
        Finding your room…
      </div>
    );
  if (!joined)
    return (
      <JoinRoom
        id={id}
        onJoined={() => {
          setJoined(true);
          sessionStorage.setItem(`c30:joined:${id}`, "1");
        }}
      />
    );
  return <ConnectedRoom id={id} />;
}
function ConnectedRoom({ id }: { id: string }) {
  const { room, guestId, connection, error, setError, send, offset } =
    useRoom(id);
  const [selected, setSelected] = useState<Video>(),
    [copied, setCopied] = useState(false),
    [bucket, setBucket] = useState("all"),
    [tour, setTour] = useState(false),
    [clock, setClock] = useState(Date.now()),
    [capacity, setCapacity] = useState(0),
    [configOpen, setConfigOpen] = useState(false),
    [rule, setRule] = useState<LengthRule>({ kind: "max", min: 1, max: 30 }),
    [format, setFormat] = useState<"hand" | "favourite">("hand"),
    [theatre, setTheatre] = useState(() => {
      try {
        return localStorage.getItem("cc:theatre") === "1";
      } catch {
        return false;
      }
    });
  const screen = useRef<HTMLDivElement>(null);
  // Theatre mode only dims the lights while a clip is actually on screen.
  const onScreen =
      !!room?.round && room.phase !== "lobby" && room.phase !== "draft",
    lightsDown = theatre && onScreen;
  useEffect(() => {
    try {
      localStorage.setItem("cc:theatre", theatre ? "1" : "0");
    } catch {
      /* the preference just won't persist */
    }
  }, [theatre]);
  useEffect(() => {
    if (!lightsDown) return;
    document.body.classList.add("theatre");
    const exit = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTheatre(false);
    };
    window.addEventListener("keydown", exit);
    return () => {
      document.body.classList.remove("theatre");
      window.removeEventListener("keydown", exit);
    };
  }, [lightsDown]);
  useEffect(() => {
    if (error) sfx("error");
  }, [error]);
  // When everyone has voted, move on by itself after a short beat to see the result.
  // The host's client sends it (only the host may change channel) and can stay put.
  const browsing = room?.settings.mode === "browse",
    autoKey =
      room?.phase === "results"
        ? browsing
          ? `r:${room.round?.id}`
          : `m:${room.matchIndex}:${room.matchClip}:${room.matches[room.matchIndex]?.winner || ""}`
        : "",
    autoDelay = browsing ? 3000 : 6000,
    isHost = !!room && room.host === guestId,
    nextRef = useRef<() => void>(() => {});
  const [stay, setStay] = useState(""),
    [autoAt, setAutoAt] = useState(0);
  useEffect(() => {
    setAutoAt(autoKey ? Date.now() + autoDelay : 0);
  }, [autoKey]);
  useEffect(() => {
    if (!autoKey || !isHost || stay === autoKey) return;
    const t = setTimeout(
      () => (browsing ? nextRef.current() : send("advance")),
      autoDelay,
    );
    return () => clearTimeout(t);
  }, [autoKey, isHost, stay]);
  // Phase stings: a whoosh as cards or ballots arrive, a fanfare for the champion.
  const phase = room?.phase;
  useEffect(() => {
    if (phase === "draft" || phase === "voting") sfx("whoosh");
    else if (phase === "complete") sfx("fanfare");
  }, [phase]);
  // Countdown beeps, then GO! once per clip (even if the server flips to playing first).
  const startedAt = room?.round?.startedAt,
    untilStart = startedAt ? startedAt - clock - offset : undefined,
    beat =
      phase === "countdown" && untilStart !== undefined
        ? Math.max(0, Math.ceil(untilStart / 1000))
        : -1,
    goFor = useRef("");
  useEffect(() => {
    const id = room?.round?.id;
    if (beat > 0) sfx("beep");
    else if (
      id &&
      goFor.current !== id &&
      untilStart !== undefined &&
      (beat === 0 || (phase === "playing" && untilStart > -1500))
    ) {
      goFor.current = id;
      sfx("go");
    }
  }, [beat, phase]);
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!room) return;
    const r = room.settings.rule;
    request<{ count: number }>(
      `/api/capacity?${new URLSearchParams({ kind: r.kind, min: String(r.min), max: String(r.max), language: room.settings.language })}`,
    )
      .then((v) => setCapacity(v.count))
      .catch((e) => setError(e.message));
  }, [
    room?.settings.rule.kind,
    room?.settings.rule.min,
    room?.settings.rule.max,
    room?.settings.language,
  ]);
  useEffect(() => {
    if (room?.phase === "draft" && room.hand.length && !selected)
      setSelected(room.hand[0]);
    if (room?.phase !== "draft") setSelected(undefined);
  }, [room?.phase, room?.hand, selected]);
  if (!room && GONE.test(error)) return <RoomGone reason={error} />;
  if (!room)
    return (
      <div className="loading">
        <Wifi size={24} />
        <h2>Connecting to your people…</h2>
        {error ? <p className="error">{error}</p> : null}
      </div>
    );
  const host = room.host === guestId,
    tournament = room.settings.mode === "tournament",
    round = room.round,
    me = room.members.find((m) => m.id === guestId),
    match = room.matches[room.matchIndex],
    entrantCount = room.members.filter((m) => !m.spectator).length;
  const chosen =
    (selected && room.hand.find((v) => v.id === selected.id)) || selected;
  // What each person is up to, shown as a chip under their name.
  const memberStatus = (m: (typeof room.members)[number]) => {
    const r = room.round,
      watching = r && room.phase !== "lobby" && room.phase !== "draft";
    if (m.spectator) return { label: "Spectating", tone: "quiet" };
    if (!m.connected) return { label: "Disconnected", tone: "away" };
    if (watching && r.skips?.includes(m.id))
      return { label: "Wants to skip", tone: "skip" };
    if (room.phase === "draft")
      return room.picked.includes(m.id)
        ? { label: "Pick locked in", tone: "done" }
        : { label: "Choosing…", tone: "busy" };
    if (watching && !r.expected.includes(m.id))
      return { label: "Joins the next clip", tone: "quiet" };
    if (room.phase === "ready")
      return r?.ready.includes(m.id)
        ? { label: "Tuned in", tone: "done" }
        : { label: "Tuning in…", tone: "busy" };
    if (watching && r.ended.includes(m.id))
      return { label: "Watched it", tone: "done" };
    if (room.phase === "countdown" || room.phase === "playing")
      return { label: "Watching", tone: "busy" };
    if (room.phase === "voting") return { label: "Voting", tone: "busy" };
    return { label: "Here for the laughs", tone: "quiet" };
  };
  // Vote to skip: more than half of the connected viewers changes channel.
  const skipVoters = room.members
      .filter((m) => m.connected && !m.spectator)
      .map((m) => m.id),
    skipVotes = (round?.skips || []).filter((id) =>
      skipVoters.includes(id),
    ).length,
    skipNeeded = Math.floor(skipVoters.length / 2) + 1,
    mySkip = !!round?.skips?.includes(guestId);
  const phaseLabel: Record<string, string> = {
    lobby: "Waiting for challengers",
    draft: "Pick your fighter",
    ready: "Ready when you are",
    countdown: "Here we go…",
    playing: "Eyes on the screen!",
    rating: "How funny was that?",
    results: "The room has spoken",
    voting: "Which one wins?",
    paused: "Quick timeout",
    complete: "We have a champion!",
  };
  const next = () => {
    let target = bucket;
    if (tour) {
      target = String(round ? Math.min(30, round.video.bucket + 1) : 1);
      setBucket(target);
    }
    send("next", { target });
  };
  nextRef.current = next;
  const startDelay = round?.startedAt
    ? Math.max(0, Math.ceil((round.startedAt - clock - offset) / 1000))
    : 0;
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy the room URL from your browser address bar.");
    }
  }
  const champ = room.entries.find((e) => e.id === room.champion);
  return (
    <div
      className={`broadcast-room phase-${room.phase} ${onScreen ? "on-air" : ""} ${onScreen || room.phase === "draft" ? "compact-head" : ""} ${lightsDown ? "theatre" : ""}`}
    >
      <div className="room-header">
        <div>
          <span className="sticker-tag">
            {tournament ? "CLIP CLASH" : "SURFING TOGETHER"} · ROOM{" "}
            {id.toUpperCase()}
          </span>
          <h1 key={room.phase} className="phase-title">
            {phaseLabel[room.phase]}
          </h1>
          <div className="room-badges">
            <span>
              <Clock size={14} />
              {ruleLabel(room.settings.rule)}
            </span>
            <span>
              <Users size={14} />
              {room.members.length}/{room.settings.maxPlayers}
            </span>
            <span
              className={
                connection === "connected" ? "connected" : "disconnected"
              }
            >
              <Wifi size={14} />
              {connection}
            </span>
          </div>
        </div>
        <button className="button outline" data-sfx="pop" onClick={copy}>
          {copied ? <Check size={17} /> : <Copy size={17} />}{" "}
          {copied ? "Copied!" : "Invite friends"}
        </button>
      </div>
      {createPortal(
        <div className="room-toasts">
          {error ? (
            <Toast key={error} tone="error" onClose={() => setError("")}>
              {error}
            </Toast>
          ) : null}
          {room.notice ? (
            <Toast key={room.notice + (room.round?.id || "")} tone="notice">
              {room.notice}
            </Toast>
          ) : null}
          {autoKey && stay !== autoKey ? (
            <div className="toast notice auto-next" role="status">
              <span>
                {tournament
                  ? match?.winner
                    ? "Next match"
                    : "Next contender"
                  : "Next clip"}{" "}
                in {Math.max(0, Math.ceil((autoAt - clock) / 1000))}s
              </span>
              {host ? (
                <button
                  className="stay"
                  data-sfx="tick"
                  onClick={() => setStay(autoKey)}
                >
                  Stay here
                </button>
              ) : null}
            </div>
          ) : null}
        </div>,
        document.body,
      )}
      <div className="room-layout">
        <section className="room-main">
          {room.phase === "lobby" ? (
            <div className="lobby-card">
              <div className="lobby-symbol">
                {tournament ? (
                  <Trophy size={52} strokeWidth={1.3} />
                ) : (
                  <Shuffle size={52} strokeWidth={1.3} />
                )}
              </div>
              <h2>
                {tournament
                  ? "A little friendly competition."
                  : "Find your next shared laugh."}
              </h2>
              <p>
                {tournament
                  ? room.settings.format === "hand"
                    ? "Everyone gets ten clips to watch privately. Choose your funniest, then meet in the bracket."
                    : "Everyone brings one eligible video. Confirm your picks, then let the room decide."
                  : "Tune into a random short video. Everyone sees the same clip and rates it afterwards."}
              </p>
              <div className="capacity-note">
                <strong>{capacity} eligible videos</strong>
                <span>
                  {tournament && entrantCount < 2
                    ? "A Clash needs at least two players. Send a friend the invite link; you can deal as soon as they join."
                    : tournament &&
                        room.settings.format === "hand" &&
                        capacity < entrantCount * 10
                      ? `Need ${entrantCount * 10} for ${entrantCount} players. Widen the length in Adjust rules, or switch to Bring a favourite.`
                      : tournament && room.settings.format === "hand"
                        ? `Need ${entrantCount * 10} for ${entrantCount} players. No overlapping hands.`
                        : "Pick from the catalogue or paste a YouTube link."}
                </span>
              </div>
              {host ? (
                <div className="lobby-actions">
                  {/* Alone in a Clash, the useful next step is inviting someone. */}
                  {tournament && entrantCount < 2 ? (
                    <button
                      className="button coral"
                      data-sfx="pop"
                      onClick={copy}
                    >
                      {copied ? <Check size={18} /> : <Copy size={18} />}
                      {copied ? "Link copied!" : "Invite a challenger"}
                    </button>
                  ) : null}
                  <button
                    className={`button ${tournament && entrantCount < 2 ? "outline" : "coral"}`}
                    onClick={() => (tournament ? send("deal") : next())}
                    disabled={
                      tournament &&
                      (entrantCount < 2 ||
                        (room.settings.format === "hand" &&
                          capacity < entrantCount * 10))
                    }
                  >
                    {tournament
                      ? room.settings.format === "hand"
                        ? "Deal the hands"
                        : "Open nominations"
                      : "Next channel"}
                    <ArrowUpRight size={18} />
                  </button>
                  <button
                    className="text-button"
                    onClick={() => {
                      setRule(room.settings.rule);
                      setFormat(room.settings.format);
                      setConfigOpen(!configOpen);
                    }}
                  >
                    <Settings2 size={16} />
                    Adjust rules
                  </button>
                </div>
              ) : (
                <p className="muted">
                  The host will start when everyone is here.
                </p>
              )}
              {configOpen && host ? (
                <div className="room-config">
                  <label>
                    Format
                    <select
                      value={format}
                      onChange={(e) => setFormat(e.target.value as any)}
                    >
                      <option value="hand">Random hand</option>
                      <option value="favourite">Bring a favourite</option>
                    </select>
                  </label>
                  <LengthRange rule={rule} onChange={setRule} />
                  <button
                    className="button small"
                    onClick={() => {
                      send("configure", {
                        settings: {
                          ...room.settings,
                          format,
                          rule,
                        },
                      });
                      setConfigOpen(false);
                    }}
                  >
                    Save rules
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {room.phase === "draft" ? (
            <>
              <div className="section-heading">
                <h2>
                  {room.settings.format === "hand"
                    ? "Your private hand"
                    : "Your contender"}
                </h2>
                <span>
                  {room.settings.format === "hand"
                    ? `${room.hand.length} CLIPS · JUST FOR YOU`
                    : "ONE VIDEO. MAKE IT COUNT."}
                </span>
              </div>
              <Player video={chosen} privateView />
              {chosen ? (
                <div className="clip-heading">
                  <div>
                    <h3>{chosen.title}</h3>
                    <p>
                      {chosen.creator} · {chosen.duration}s
                    </p>
                  </div>
                  <button
                    className={`button ${room.pick?.id === chosen.id ? "dark" : "coral"}`}
                    onClick={() => send("nominate", { videoId: chosen.id })}
                  >
                    {room.pick?.id === chosen.id ? (
                      <Check size={17} />
                    ) : (
                      <Trophy size={17} />
                    )}{" "}
                    {room.pick?.id === chosen.id
                      ? "Your confirmed pick"
                      : "Back this clip"}
                  </button>
                </div>
              ) : null}
              {room.settings.format === "hand" ? (
                <>
                  <div className="hand-grid">
                    {room.hand.map((v, i) => (
                      <button
                        key={v.id}
                        className={`hand-card ${chosen?.id === v.id ? "selected" : ""} ${room.pick?.id === v.id ? "picked" : ""}`}
                        style={{ animationDelay: `${i * 45}ms` }}
                        onClick={() => setSelected(v)}
                      >
                        <div className="hand-thumb">
                          {v.demo ? (
                            <span>✦</span>
                          ) : (
                            <img src={v.thumbnail} alt="" loading="lazy" />
                          )}
                          <b>{v.duration}s</b>
                          {room.pick?.id === v.id ? <Check size={16} /> : null}
                        </div>
                        <small>CLIP {String(i + 1).padStart(2, "0")}</small>
                        <strong>{v.title}</strong>
                      </button>
                    ))}
                  </div>
                  {chosen ? (
                    <button
                      className="text-button"
                      onClick={() => {
                        send("replace", { videoId: chosen.id });
                        setSelected(undefined);
                      }}
                    >
                      <RotateCcw size={15} />
                      This clip won’t play — replace it
                    </button>
                  ) : null}
                </>
              ) : (
                <>
                  <Submit onVideo={(v) => setSelected(v)} />
                  <CandidatePicker
                    rule={room.settings.rule}
                    language={room.settings.language}
                    onVideo={setSelected}
                  />
                </>
              )}
              {host ? (
                <div className="draft-footer">
                  <span>
                    {room.picked.length}/{entrantCount} picks confirmed
                  </span>
                  <button
                    className="button coral"
                    disabled={room.picked.length < entrantCount}
                    onClick={() => send("lock")}
                  >
                    Lock picks & start
                    <Trophy size={17} />
                  </button>
                  <button
                    className="text-button"
                    onClick={() => send("restart")}
                  >
                    Restart preparation
                  </button>
                </div>
              ) : (
                <p className="muted">
                  {room.pick
                    ? "Pick confirmed. You can change it until the host locks the bracket."
                    : "Watch at your own pace, then back your funniest."}
                </p>
              )}
            </>
          ) : null}
          {round && room.phase !== "draft" && room.phase !== "lobby" ? (
            <>
              <div className="screen-anchor" ref={screen} />
              {tournament ? (
                <div className="section-heading">
                  <h2>
                    Round {match?.round} · contender {room.matchClip + 1} of 2
                  </h2>
                  <span>
                    {room.phase === "countdown"
                      ? `STARTING IN ${startDelay}`
                      : room.phase.toUpperCase()}
                  </span>
                </div>
              ) : null}
              <Player
                video={round.video}
                roundId={round.id}
                startAt={round.startedAt}
                offset={offset}
                controls={
                  <>
                    {!tournament && host ? (
                      <button
                        className={`tv-control next ${["rating", "results"].includes(room.phase) ? "nudge" : ""}`}
                        onClick={next}
                        aria-label="Next channel"
                        title="Next channel"
                      >
                        <SkipForward size={18} fill="currentColor" />
                        <span>NEXT</span>
                      </button>
                    ) : null}
                    {!tournament &&
                    skipVoters.length > 1 &&
                    me &&
                    !me.spectator ? (
                      <button
                        className="tv-control skip"
                        aria-pressed={mySkip}
                        onClick={() => send("skip", { roundId: round.id })}
                        aria-label={`Vote to skip: ${skipVotes} of ${skipNeeded} needed`}
                        title={
                          mySkip
                            ? "Take back your skip vote"
                            : `Skips when ${skipNeeded} of ${skipVoters.length} vote`
                        }
                      >
                        <ThumbsDown size={18} />
                        <span>
                          SKIP {skipVotes}/{skipNeeded}
                        </span>
                      </button>
                    ) : null}
                    <button
                      className="tv-control"
                      aria-pressed={theatre}
                      onClick={() => {
                        // The one time the page moves for you: you asked for the big screen.
                        if (!theatre)
                          requestAnimationFrame(() =>
                            revealPlayer(screen.current),
                          );
                        setTheatre(!theatre);
                      }}
                      aria-label="Theatre mode"
                      data-sfx="whoosh"
                      title={
                        theatre ? "Leave theatre mode (Esc)" : "Theatre mode"
                      }
                    >
                      <Maximize2 size={18} />
                      <span>THEATRE</span>
                    </button>
                  </>
                }
                onReady={() => {
                  if (
                    round.expected.includes(guestId) &&
                    room.phase === "ready"
                  )
                    send("ready", { roundId: round.id });
                }}
                onEnded={() => {
                  if (
                    round.expected.includes(guestId) &&
                    ["playing", "countdown"].includes(room.phase)
                  )
                    send("ended", { roundId: round.id });
                }}
                onError={() => {
                  if (round.expected.includes(guestId))
                    send("failed", { roundId: round.id });
                }}
                overlay={
                  room.phase === "countdown" ? (
                    <div
                      className="screen-overlay countdown-overlay"
                      role="status"
                    >
                      <span>EVERYONE STARTS TOGETHER</span>
                      <Burst className="countdown-burst" key={startDelay}>
                        {startDelay || "GO!"}
                      </Burst>
                    </div>
                  ) : tournament && room.phase === "voting" && match ? (
                    <div className="screen-overlay ballot-overlay">
                      <span className="sticker-tag">
                        {room.voteAttempt ? "TIEBREAK" : "THE CHOICE IS YOURS"}{" "}
                        ·{" "}
                        {Math.max(
                          0,
                          Math.ceil(
                            ((room.voteDeadline || clock) - clock - offset) /
                              1000,
                          ),
                        )}
                        S LEFT
                      </span>
                      <h2>Which clip takes it?</h2>
                      <div className="vote-options">
                        {[match.a, match.b!].map((entry, i) => {
                          const e = room.entries.find((e) => e.id === entry)!;
                          return (
                            <button
                              key={entry}
                              className={`side-${i ? "b" : "a"} ${room.vote === entry ? "selected" : ""}`}
                              data-sfx="bonk"
                              disabled={
                                ![match.a, match.b!].every((id) =>
                                  room.matchWatched[guestId]?.includes(id),
                                )
                              }
                              onClick={() =>
                                send("vote", {
                                  matchId: match.id,
                                  choice: entry,
                                })
                              }
                            >
                              <span>{i === 0 ? "A" : "B"}</span>
                              <strong>{e.video.title}</strong>
                              {room.vote === entry ? <Check size={22} /> : null}
                            </button>
                          );
                        })}
                        <Burst className="vs-burst">VS</Burst>
                      </div>
                      <small>
                        {room.voteCount}/{room.roster.length} votes in · totals
                        stay hidden
                      </small>
                    </div>
                  ) : !tournament ? (
                    <RateOverlay
                      key={round.id}
                      open={round.ended.includes(guestId)}
                      mine={room.myRating}
                      average={
                        room.phase === "results"
                          ? room.results.find(
                              (r) => r.videoId === round.video.id,
                            )?.average
                          : undefined
                      }
                      onRate={(score) =>
                        send("rate", { roundId: round.id, score })
                      }
                    />
                  ) : null
                }
              />
              <div className="clip-heading">
                <div>
                  <h3>{round.video.title}</h3>
                  <p>
                    {round.video.creator} · {round.video.duration}s · YouTube
                    {round.video.demo ? " simulation" : ""}
                  </p>
                </div>
                <Report video={round.video} />
              </div>
              {room.phase === "ready" ? (
                <div className="playback-actions" role="status">
                  <span className="ready-dots" aria-hidden="true">
                    {round.expected.map((id) => (
                      <i
                        key={id}
                        className={round.ready.includes(id) ? "on" : ""}
                      />
                    ))}
                  </span>
                  <span>
                    {round.ready.length}/{round.expected.length} players tuned
                    in. The countdown starts as soon as everyone is.
                  </span>
                </div>
              ) : null}
              {host &&
              clock - round.preparedAt > 15000 &&
              ["ready", "playing", "paused"].includes(room.phase) ? (
                <button
                  className="text-button"
                  onClick={() => send("continueWithout", { roundId: round.id })}
                >
                  Continue without unavailable viewers
                </button>
              ) : null}
              {host ? (
                <div className="host-controls">
                  <button
                    className="text-button"
                    onClick={() => send("replay", { roundId: round.id })}
                  >
                    <RotateCcw size={15} />
                    Replay
                  </button>
                  {tournament && room.phase === "results" ? (
                    <button
                      className="button coral"
                      onClick={() => send("advance")}
                    >
                      {match?.winner
                        ? "Next match"
                        : "Watch the other contender"}
                      <SkipForward size={17} />
                    </button>
                  ) : null}
                  {room.phase === "paused" ? (
                    <button
                      className="text-button"
                      onClick={() => send("reopenVote")}
                    >
                      Reopen voting
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
          {!tournament && host && onScreen ? (
            <>
              <div className="channel-settings">
                <label>
                  <Clock size={16} />
                  <span>Next channel:</span>
                  <select
                    aria-label="Next clip length"
                    value={bucket}
                    onChange={(e) => {
                      setBucket(e.target.value);
                      setTour(false);
                    }}
                  >
                    <option value="all">Any length</option>
                    {Array.from({ length: 30 }, (_, i) => (
                      <option value={i + 1} key={i}>
                        {i + 1}s clips
                      </option>
                    ))}
                  </select>
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={tour}
                    onChange={(e) => setTour(e.target.checked)}
                  />
                  Take the 1→30 tour
                </label>
              </div>
              <Submit />
            </>
          ) : null}
          {tournament && room.phase === "results" && !round && host ? (
            <div className="match-result">
              <Trophy size={44} />
              <h2>
                {room.entries.find((e) => e.id === match?.winner)?.video.title}{" "}
                advances.
              </h2>
              <p>
                {match?.decision === "random"
                  ? "A random draw settled the tied revote."
                  : "The room has chosen."}
              </p>
              <button className="button coral" onClick={() => send("advance")}>
                Continue bracket
                <ArrowUpRight size={18} />
              </button>
            </div>
          ) : null}
          {room.phase === "complete" && champ ? (
            <div className="champion-card">
              <div className="champion-confetti" aria-hidden="true">
                {Array.from({ length: 28 }, (_, i) => (
                  <i
                    key={i}
                    style={{
                      left: `${3 + ((i * 37) % 94)}%`,
                      animationDelay: `${(i % 7) * 90 + Math.floor(i / 7) * 40}ms`,
                      background: [
                        "var(--tangerine)",
                        "var(--butter)",
                        "var(--teal)",
                        "var(--grape)",
                        "var(--pink)",
                      ][i % 5],
                    }}
                  />
                ))}
              </div>
              <span className="sticker-tag">THE ROOM’S FUNNIEST</span>
              <Burst className="champion-burst" spikes={16}>
                <Trophy size={64} strokeWidth={2} />
              </Burst>
              <h2>{champ.video.title}</h2>
              <p>
                Backed by {room.members.find((m) => m.id === champ.owner)?.name}
              </p>
              <Player video={champ.video} privateView />
              {host ? (
                <button
                  className="button coral"
                  onClick={() => send("restart")}
                >
                  Play again
                  <RotateCcw size={18} />
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
        <aside className="room-aside">
          <div className="people-card">
            <div className="section-heading">
              <h3>The players</h3>
              <Users size={17} />
            </div>
            {room.members.map((m) => {
              const status = memberStatus(m);
              return (
                <div
                  className={`member ${m.connected ? "" : "away"}`}
                  key={m.id}
                >
                  <PlayerTv id={m.id} name={m.name} offline={!m.connected} />
                  <div>
                    <strong>
                      <span className="member-name">{m.name}</span>
                      {m.id === guestId ? (
                        <em className="member-tag you">YOU</em>
                      ) : null}
                      {m.id === room.host ? (
                        <em className="member-tag host">
                          <Crown size={11} /> HOST
                        </em>
                      ) : null}
                    </strong>
                    <span className={`member-status ${status.tone}`}>
                      {status.label}
                    </span>
                  </div>
                  {host &&
                  m.id !== guestId &&
                  !m.spectator &&
                  ["lobby", "draft"].includes(room.phase) ? (
                    <button
                      className="member-remove"
                      aria-label={`Move ${m.name} to spectators`}
                      title="Move to spectators"
                      onClick={() => send("spectate", { memberId: m.id })}
                    >
                      −
                    </button>
                  ) : null}
                </div>
              );
            })}
            <button className="text-button" data-sfx="pop" onClick={copy}>
              <LinkIcon size={15} />
              Copy invite link
            </button>
          </div>
          {room.matches.length ? (
            <div className="bracket-card">
              <div className="section-heading">
                <h3>The bracket</h3>
                <Trophy size={17} />
              </div>
              {[...new Set(room.matches.map((m) => m.round))].map((r) => (
                <div className="bracket-round" key={r}>
                  <span className="round-label">ROUND {r}</span>
                  {room.matches
                    .filter((m) => m.round === r)
                    .map((m) => (
                      <div
                        className={`bracket-match ${m.id === match?.id ? "current" : ""}`}
                        key={m.id}
                      >
                        {[m.a, m.b].filter(Boolean).map((e) => (
                          <div
                            key={e}
                            className={m.winner === e ? "winner" : ""}
                          >
                            <span>
                              {
                                room.entries.find((entry) => entry.id === e)
                                  ?.video.title
                              }
                            </span>
                            {m.winner === e ? <Check size={13} /> : null}
                          </div>
                        ))}
                        {m.decision === "bye" ? <small>Bye</small> : null}
                      </div>
                    ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="room-tip">
              <strong>One room. Many laughs.</strong>
              <p>
                {tournament
                  ? "Your candidates are private. The room sees only confirmed contenders once the bracket starts."
                  : "Ratings belong to this app. Rewatching never adds another vote."}
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
function CandidatePicker({
  rule,
  language,
  onVideo,
}: {
  rule: { kind: string; min: number; max: number };
  language: string;
  onVideo: (v: Video) => void;
}) {
  const [videos, setVideos] = useState<Video[]>([]),
    [error, setError] = useState(""),
    [offset, setOffset] = useState(0),
    [total, setTotal] = useState(0);
  useEffect(() => {
    request<{ videos: Video[]; total: number }>(
      `/api/catalogue?${new URLSearchParams({ ...Object.fromEntries(Object.entries(rule).map(([k, v]) => [k, String(v)])), language, offset: String(offset), limit: "20" })}`,
    )
      .then((r) => {
        setVideos(r.videos);
        setTotal(r.total);
      })
      .catch((e) => setError(e.message));
  }, [rule.kind, rule.min, rule.max, language, offset]);
  return (
    <div className="candidate-picker">
      <h3>Or choose from the catalogue</h3>
      {error ? <p className="error">{error}</p> : null}
      <div className="candidate-list">
        {videos.map((v) => (
          <button key={v.id} onClick={() => onVideo(v)}>
            <span>{v.title}</span>
            <small>{v.duration}s</small>
            <ArrowUpRight size={15} />
          </button>
        ))}
      </div>
      <div className="pager">
        <button
          disabled={!offset}
          onClick={() => setOffset(Math.max(0, offset - 20))}
        >
          Previous
        </button>
        <span>
          {offset + 1}–{Math.min(total, offset + 20)} of {total}
        </span>
        <button
          disabled={offset + 20 >= total}
          onClick={() => setOffset(offset + 20)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
// Floating message that never shifts the page; notices fade after a few seconds.
function Toast({
  tone,
  children,
  onClose,
}: {
  tone: "error" | "notice";
  children: React.ReactNode;
  onClose?: () => void;
}) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const t = setTimeout(
      () => (onClose ? onClose() : setShown(false)),
      tone === "error" ? 9000 : 5000,
    );
    return () => clearTimeout(t);
  }, []);
  if (!shown) return null;
  return (
    <div
      className={`toast ${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <span>{children}</span>
      <button
        onClick={() => (onClose ? onClose() : setShown(false))}
        aria-label="Dismiss"
        data-sfx="tick"
      >
        ×
      </button>
    </div>
  );
}
