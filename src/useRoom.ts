import { useCallback, useEffect, useRef, useState } from "react";
import { API, authed, session } from "./api";
import type { Command, RoomView } from "../shared/model";
export function useRoom(roomId: string | undefined) {
  const [room, setRoom] = useState<RoomView>();
  const [guestId, setGuestId] = useState("");
  const [connection, setConnection] = useState("offline");
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const ws = useRef<WebSocket | undefined>(undefined);
  // The last completion signal, resent if it beat the server's clock by a hair.
  const lastEnded = useRef<{ data: Partial<Command>; tries: number }>(
    undefined,
  );
  useEffect(() => {
    setRoom(undefined);
    setError("");
    if (!roomId) {
      setConnection("offline");
      return;
    }
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      attempt = 0;
    let socket: WebSocket;
    // Clock sync. Snapshots give a lower bound on the server offset (they were stamped
    // before travelling here). Pings give an estimate centred on the round trip, and the
    // fastest round trip is the most accurate. Combining both keeps every viewer's
    // countdown within a few milliseconds of the server's.
    let floor = -Infinity,
      bestRtt = Infinity,
      estimate = -Infinity,
      pinger: ReturnType<typeof setInterval> | undefined;
    const sent = new Map<string, number>();
    const publish = () => {
      const next = Math.max(floor, estimate);
      if (Number.isFinite(next)) setOffset(Math.round(next));
    };
    const ping = () => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      const id = crypto.randomUUID();
      sent.set(id, Date.now());
      socket.send(JSON.stringify({ id, type: "ping" }));
    };
    async function connect() {
      if (stopped) return;
      setConnection(attempt ? "reconnecting" : "connecting");
      try {
        const s = await session();
        if (stopped) return;
        setGuestId(s.id);
        const { ticket } = await authed<{ ticket: string }>(
          `/api/rooms/${roomId}/ticket`,
          {},
        );
        if (stopped) return;
        const base = API || location.origin;
        const url = new URL(`${base}/api/rooms/${roomId}/ws`);
        url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        url.searchParams.set("ticket", ticket);
        socket = new WebSocket(url);
        ws.current = socket;
        socket.onopen = () => {
          if (stopped) return;
          attempt = 0;
          setConnection("connected");
          [0, 300, 600, 900, 1200].forEach((ms) => setTimeout(ping, ms));
          clearInterval(pinger);
          pinger = setInterval(ping, 20000);
          const auto = sessionStorage.getItem("c30:autoNext");
          if (auto === roomId) {
            sessionStorage.removeItem("c30:autoNext");
            const target = sessionStorage.getItem("c30:firstBucket") || "all";
            sessionStorage.removeItem("c30:firstBucket");
            socket.send(
              JSON.stringify({ id: crypto.randomUUID(), type: "next", target }),
            );
          }
        };
        // Each snapshot arrives after the server stamped it, so serverTime − now can only
        // underestimate the clock offset. Keeping the best sample converges on the true
        // offset without ever running ahead of the server, which would send "ended" early.
        socket.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === "snapshot") {
            setRoom(m.room);
            const sample = m.serverTime - Date.now();
            if (sample > floor) {
              floor = sample;
              publish();
            }
          } else if (m.type === "pong") {
            const t0 = sent.get(m.echo),
              t1 = Date.now();
            sent.delete(m.echo);
            if (t0 === undefined || t1 - t0 > bestRtt) return;
            bestRtt = t1 - t0;
            estimate = m.serverTime - (t0 + t1) / 2;
            publish();
          } else if (
            m.type === "error" &&
            m.error === "Playback has not reached voting time yet." &&
            lastEnded.current &&
            lastEnded.current.tries < 4
          ) {
            const retry = lastEnded.current;
            retry.tries++;
            setTimeout(() => {
              if (socket.readyState === WebSocket.OPEN)
                socket.send(
                  JSON.stringify({
                    id: crypto.randomUUID(),
                    type: "ended",
                    ...retry.data,
                  }),
                );
            }, 300 * retry.tries);
          } else if (
            m.type === "error" &&
            // A skip or replay can overtake in-flight progress for the old clip.
            m.error !== "That playback round has ended."
          )
            setError(m.error);
        };
        socket.onclose = () => {
          clearInterval(pinger);
          if (stopped) return;
          setConnection("reconnecting");
          timer = setTimeout(connect, Math.min(10000, 1000 * 2 ** attempt++));
        };
        socket.onerror = () =>
          setError("Connection interrupted. Reconnecting…");
      } catch (e) {
        if (stopped) return;
        setError((e as Error).message);
        setConnection("offline");
        timer = setTimeout(connect, Math.min(10000, 1000 * 2 ** attempt++));
      }
    }
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(pinger);
      socket?.close();
      ws.current = undefined;
    };
  }, [roomId]);
  const send = useCallback((type: string, data: Partial<Command> = {}) => {
    setError("");
    if (ws.current?.readyState !== WebSocket.OPEN) {
      setError("The room is reconnecting. Try again shortly.");
      return;
    }
    if (type === "ended") lastEnded.current = { data, tries: 0 };
    ws.current.send(JSON.stringify({ id: crypto.randomUUID(), type, ...data }));
  }, []);
  return { room, guestId, connection, error, setError, send, offset };
}
