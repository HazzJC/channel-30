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
        let best = -Infinity;
        socket.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === "snapshot") {
            setRoom(m.room);
            const sample = m.serverTime - Date.now();
            if (sample > best) {
              best = sample;
              setOffset(sample);
            }
          } else if (
            m.type === "error" &&
            // A skip or replay can overtake in-flight progress for the old clip.
            m.error !== "That playback round has ended."
          )
            setError(m.error);
        };
        socket.onclose = () => {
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
    ws.current.send(JSON.stringify({ id: crypto.randomUUID(), type, ...data }));
  }, []);
  return { room, guestId, connection, error, setError, send, offset };
}
