import { DurableObject } from "cloudflare:workers";
import {
  command,
  newRoom,
  nextWake,
  join,
  roomView,
  skipWouldPass,
  tick,
} from "../shared/game";
import {
  validateSettings,
  eligible,
  type Command,
  type RoomState,
} from "../shared/model";
import { pool, publishRating, decode } from "./catalogue";
import { json, type Env } from "./env";
// Batch saves at least this far apart; much further apart if a room is unusually busy.
const WRITE_GAP = 2000,
  BUSY_GAP = 15000,
  BUSY_WRITES_PER_HOUR = 600;
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
export class WatchRoom extends DurableObject<Env> {
  private state?: RoomState;
  // Free-tier Durable Objects allow 100,000 rows written a day, so storage is only
  // touched when something actually changed. "saved" is the last state written,
  // "alarmAt" the alarm already set, and socket tickets (valid for 30s) are
  // remembered in memory rather than stored.
  private saved = "";
  private alarmAt = 0;
  private retries = 0;
  private resultsSaved = false;
  private tickets = new Map<string, number>();
  // Write coalescing: a burst of actions (everyone pressing ready) is saved once.
  // A room writing unusually often slows down further, and an alarm that keeps
  // firing back-to-back is held off for a minute: belt and braces for the budget.
  private lastWrite = 0;
  private pending?: ReturnType<typeof setTimeout>;
  private hour = 0;
  private writesThisHour = 0;
  private alarmFires: number[] = [];
  private holdAlarmsUntil = 0;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.state = await ctx.storage.get<RoomState>("state");
      this.saved = this.state ? JSON.stringify(this.state) : "";
      this.alarmAt = (await ctx.storage.getAlarm()) || 0;
    });
  }
  /**
   * Saves the state if it changed (now, or batched with other changes a moment
   * later) and returns whether it changed. Urgent saves never wait.
   */
  private async persist(urgent = false) {
    if (!this.state) return false;
    const json = JSON.stringify(this.state);
    const changed = json !== this.saved;
    if (changed) {
      const now = Date.now();
      if (Math.floor(now / 3600000) !== this.hour) {
        this.hour = Math.floor(now / 3600000);
        this.writesThisHour = 0;
      }
      const gap =
        this.writesThisHour > BUSY_WRITES_PER_HOUR ? BUSY_GAP : WRITE_GAP;
      const wait = this.lastWrite + gap - now;
      if (!urgent && wait > 0) {
        this.pending ??= setTimeout(() => {
          this.pending = undefined;
          void this.ctx.blockConcurrencyWhile(() => this.persist(true));
        }, wait);
      } else {
        clearTimeout(this.pending);
        this.pending = undefined;
        await this.ctx.storage.put("state", this.state);
        this.saved = json;
        this.lastWrite = now;
        this.writesThisHour++;
      }
    }
    await this.schedule();
    return changed;
  }
  private async schedule() {
    if (!this.state) return;
    const now = Date.now();
    let at = nextWake(this.state, now, this.retries);
    if (!at) return;
    if (now < this.holdAlarmsUntil) at = Math.max(at, this.holdAlarmsUntil);
    if (at === this.alarmAt) return;
    await this.ctx.storage.setAlarm(at);
    this.alarmAt = at;
  }
  /** Deletes everything this room stored; used once it's closed or never existed. */
  private async erase() {
    clearTimeout(this.pending);
    this.pending = undefined;
    for (const socket of this.ctx.getWebSockets())
      socket.close(4000, "Room expired");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.state = undefined;
    this.saved = "";
    this.alarmAt = 0;
  }
  private broadcast() {
    if (!this.state) return;
    for (const socket of this.ctx.getWebSockets()) {
      const a = socket.deserializeAttachment() as { guestId: string };
      try {
        socket.send(
          JSON.stringify({
            type: "snapshot",
            room: roomView(this.state, a.guestId),
            serverTime: Date.now(),
          }),
        );
      } catch {
        /* A disconnected socket will be removed by close handler. */
      }
    }
  }
  async fetch(request: Request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const path = new URL(request.url).pathname;
      const guest = request.headers.get("X-Guest-Id") || "";
      if (path === "/create") {
        if (this.state) return json({ error: "Room already exists." }, 409);
        const b = (await request.json()) as any;
        this.state = newRoom(b.id, guest, b.name, validateSettings(b.settings));
        await this.persist(true);
        return json(roomView(this.state, guest));
      }
      if (path === "/sweep") {
        // The daily tidy-up: a finished or empty room deletes its own storage.
        if (this.state) tick(this.state, Date.now(), random);
        if (!this.state || (this.state.closed && !this.state.outbox.length)) {
          await this.erase();
          return json({ gone: true });
        }
        // Still in use: drop socket-ticket keys left by the previous version.
        const old = [
          ...(
            await this.ctx.storage.list({ prefix: "ticket:", limit: 512 })
          ).keys(),
        ];
        for (let i = 0; i < old.length; i += 128)
          await this.ctx.storage.delete(old.slice(i, i + 128));
        await this.persist(true);
        return json({ gone: false });
      }
      if (!this.state) return json({ error: "Room not found." }, 404);
      tick(this.state, Date.now(), random);
      if (this.state.closed)
        return json({ error: "This room has expired." }, 410);
      if (path === "/join") {
        const b = (await request.json()) as { name: string };
        try {
          join(this.state, guest, b.name);
          this.state.version++;
          await this.persist();
          this.broadcast();
          return json(roomView(this.state, guest));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (!this.state.members.some((m) => m.id === guest))
        return json({ error: "Join this room first." }, 403);
      if (path === "/snapshot") return json(roomView(this.state, guest));
      if (path === "/ws") {
        const nonce = request.headers.get("X-Ticket-Nonce")!,
          now = Date.now();
        for (const [key, at] of this.tickets)
          if (now - at > 60000) this.tickets.delete(key);
        if (this.tickets.has(nonce))
          return json({ error: "Ticket already used." }, 401);
        this.tickets.set(nonce, now);
        const pair = new WebSocketPair();
        const client = pair[0],
          server = pair[1];
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({
          guestId: guest,
          count: 0,
          window: Date.now(),
        });
        const m = this.state.members.find((m) => m.id === guest)!;
        m.connected = true;
        delete m.disconnectedAt;
        this.state.lastActive = Date.now();
        await this.persist();
        this.broadcast();
        return new Response(null, { status: 101, webSocket: client });
      }
      return json({ error: "Not found." }, 404);
    });
  }
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    await this.ctx.blockConcurrencyWhile(async () => {
      if (!this.state) return;
      const a = socket.deserializeAttachment() as {
        guestId: string;
        count: number;
        window: number;
      };
      if (typeof message !== "string" || message.length > 4096) {
        socket.close(1009, "Command too large");
        return;
      }
      if (Date.now() - a.window > 60000) {
        a.count = 0;
        a.window = Date.now();
      }
      a.count++;
      socket.serializeAttachment(a);
      if (a.count > 100) {
        socket.send(
          JSON.stringify({
            type: "error",
            error: "Too many room actions. Wait a minute.",
          }),
        );
        return;
      }
      try {
        const c = JSON.parse(message) as Command;
        if (c.type === "ping") {
          socket.send(
            JSON.stringify({
              type: "pong",
              serverTime: Date.now(),
              echo: c.id,
            }),
          );
          return;
        }
        const next = structuredClone(this.state);
        if (
          c.type === "lock" ||
          (c.type === "nominate" && next.settings.format === "hand")
        ) {
          const ids =
            c.type === "lock"
              ? Object.values(next.picks).map((v) => v.id)
              : [c.videoId];
          if (ids.length) {
            const rows = await this.env.DB.prepare(
              `SELECT * FROM videos WHERE id IN (${ids.map(() => "?").join(",")}) AND active=1 AND validated_at>=?`,
            )
              .bind(...ids, Date.now() - 30 * 86400000)
              .all();
            if (
              rows.results.length !== ids.length ||
              rows.results.some(
                (row) => !eligible(decode(row), next.settings.rule),
              )
            )
              throw new Error(
                "A candidate is no longer eligible. Replace it or choose another before starting.",
              );
          }
        }
        const needsPool =
          ["deal", "replace", "next"].includes(c.type) ||
          // Only the deciding skip vote needs the catalogue.
          (c.type === "skip" && skipWouldPass(next, a.guestId)) ||
          (c.type === "nominate" && next.settings.format === "favourite");
        const candidates = needsPool
          ? await pool(this.env, next.settings.rule, next.settings.language)
          : [];
        command(
          next,
          a.guestId,
          c,
          candidates,
          Date.now(),
          () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296,
        );
        this.state = next;
        // One write per action: publish any ratings first, then save once.
        await this.flush();
        await this.persist();
        this.broadcast();
      } catch (e) {
        socket.send(
          JSON.stringify({ type: "error", error: (e as Error).message }),
        );
      }
    });
  }
  private async flush() {
    if (!this.state) return;
    while (this.state.outbox.length) {
      try {
        await publishRating(this.env, this.state.outbox[0]);
        this.state.outbox.shift();
        this.retries = 0;
      } catch {
        this.retries++;
        break;
      }
    }
    if (this.state.phase === "complete" && !this.resultsSaved) {
      this.resultsSaved = true;
      await this.env.DB.prepare(
        "INSERT INTO room_results(id,value,at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
      )
        .bind(
          this.state.id,
          JSON.stringify({
            id: this.state.id,
            champion: this.state.champion,
            settings: this.state.settings,
            members: this.state.members.map(({ id, name }) => ({ id, name })),
            entries: this.state.entries.map(({ id, owner, video }) => ({
              id,
              owner,
              videoId: video.id,
            })),
            matches: this.state.matches,
          }),
          Date.now(),
        )
        .run();
    }
  }
  async webSocketClose(socket: WebSocket) {
    await this.ctx.blockConcurrencyWhile(async () => {
      if (!this.state) return;
      const a = socket.deserializeAttachment() as { guestId: string };
      if (
        this.ctx
          .getWebSockets()
          .some(
            (ws) =>
              ws !== socket &&
              (ws.deserializeAttachment() as any)?.guestId === a.guestId,
          )
      )
        return;
      const m = this.state.members.find((m) => m.id === a.guestId);
      if (m) {
        m.connected = false;
        m.disconnectedAt = Date.now();
      }
      await this.persist();
      this.broadcast();
    });
  }
  async webSocketError(socket: WebSocket) {
    await this.webSocketClose(socket);
  }
  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      this.alarmAt = 0; // this alarm has fired
      const now = Date.now();
      this.alarmFires = [
        ...this.alarmFires.filter((t) => now - t < 10000),
        now,
      ];
      if (this.alarmFires.length >= 5) this.holdAlarmsUntil = now + 60000;
      if (!this.state) return;
      tick(this.state, Date.now(), random);
      await this.flush();
      if (this.state.closed && !this.state.outbox.length) {
        await this.erase();
        return;
      }
      if (await this.persist(true)) this.broadcast();
    });
  }
}
// Per-minute counters kept in memory: rate limiting is best effort, and storing a
// row for every checked request used up the free tier's daily write allowance.
export class RateLimiter extends DurableObject<Env> {
  private minute = 0;
  private counts = new Map<string, number>();
  async fetch(req: Request) {
    if (new URL(req.url).pathname === "/sweep") {
      await this.ctx.storage.deleteAll();
      return json({ gone: true });
    }
    const { action, limit } = (await req.json()) as {
      action: string;
      limit: number;
    };
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.counts.clear();
    }
    const count = (this.counts.get(action) || 0) + 1;
    this.counts.set(action, count);
    return json({ allowed: count <= limit }, count <= limit ? 200 : 429);
  }
  // Clears counters stored by the previous version, once.
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
