import type { RoomView, Settings, Video } from "../shared/model";
export const API = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");
type Session = { id: string; token: string; expiresAt: number };
let pending: Promise<Session> | undefined;
export async function request<T>(
  path: string,
  body?: unknown,
  token?: string,
): Promise<T> {
  const r = await fetch(API + path, {
    credentials: path.startsWith("/api/admin") ? "include" : "omit",
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.headers.get("Content-Type")?.includes("application/json"))
    throw new Error(
      path.startsWith("/api/admin")
        ? "Sign in to administration, then refresh."
        : "The API returned an unexpected response. Check the backend URL.",
    );
  const data = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}
export async function session(challenge?: string): Promise<Session> {
  let stored: Session | undefined;
  try {
    stored = JSON.parse(localStorage.getItem("c30:session:v1") || "null");
  } catch {
    /* invalid local data is replaced */
  }
  if (stored?.token && stored.expiresAt > Date.now() + 3600000) return stored;
  if (pending) return pending;
  pending = (async () => {
    const s =
      stored?.token && stored.expiresAt > Date.now()
        ? await request<Session>("/api/guest/renew", {}, stored.token)
        : await request<Session>("/api/guest", { challenge });
    localStorage.setItem("c30:session:v1", JSON.stringify(s));
    return s;
  })();
  try {
    return await pending;
  } finally {
    pending = undefined;
  }
}
export async function authed<T>(
  path: string,
  body?: unknown,
  challenge?: string,
) {
  return request<T>(path, body, (await session(challenge)).token);
}
export async function createRoom(
  name: string,
  settings: Settings,
  challenge?: string,
) {
  const room = await authed<RoomView>(
    "/api/rooms",
    { name, settings },
    challenge,
  );
  sessionStorage.setItem(`c30:joined:${room.id}`, "1");
  return room;
}
export function submitLink(url: string, challenge?: string) {
  return authed<{ video: Video; existing: boolean }>(
    "/api/submit",
    { url, challenge },
    challenge,
  );
}
export function navigate(path: string) {
  location.hash = path;
}
