import { DurableObject } from "cloudflare:workers";
import {
  absentSince,
  command,
  DROP_ABSENT_AFTER,
  newRoom,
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
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
export class WatchRoom extends DurableObject<Env> {
  private state?: RoomState;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.state = await ctx.storage.get<RoomState>("state");
    });
  }
  private async persist() {
    if (!this.state) return;
    await this.ctx.storage.put("state", this.state);
    await this.schedule();
  }
  private async schedule() {
    if (!this.state) return;
    const s = this.state;
    if (s.closed) {
      if (s.outbox.length) await this.ctx.storage.setAlarm(Date.now() + 5000);
      return;
    }
    const times = [s.lastActive + 86400001];
    if (s.phase === "countdown" && s.round?.startedAt)
      times.push(s.round.startedAt);
    if (s.voteDeadline) times.push(s.voteDeadline);
    const host = s.members.find((m) => m.id === s.host);
    if (
      host &&
      !host.connected &&
      host.disconnectedAt &&
      s.members.some((m) => m.connected && !m.spectator)
    )
      times.push(host.disconnectedAt + 30001);
    // Wake up to stop waiting for viewers who dropped out mid-round.
    if (s.round && ["ready", "playing", "rating"].includes(s.phase))
      for (const id of s.round.expected) {
        const since = absentSince(s, id);
        if (since !== undefined) times.push(since + DROP_ABSENT_AFTER + 1);
      }
    if (s.outbox.length) times.push(Date.now() + 5000);
    await this.ctx.storage.setAlarm(
      Math.max(Date.now() + 100, Math.min(...times)),
    );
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
        await this.persist();
        return json(roomView(this.state, guest));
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
        const nonce = request.headers.get("X-Ticket-Nonce")!;
        if (await this.ctx.storage.get(`ticket:${nonce}`))
          return json({ error: "Ticket already used." }, 401);
        await this.ctx.storage.put(`ticket:${nonce}`, Date.now());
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
        await this.persist();
        this.broadcast();
        await this.flush();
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
        await this.ctx.storage.put("state", this.state);
      } catch {
        await this.schedule();
        break;
      }
    }
    if (this.state.phase === "complete") {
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
      if (!this.state) return;
      tick(this.state, Date.now(), random);
      await this.flush();
      if (this.state.closed && !this.state.outbox.length) {
        for (const socket of this.ctx.getWebSockets())
          socket.close(4000, "Room expired");
        await this.ctx.storage.deleteAll();
        this.state = undefined;
        return;
      }
      const tickets = await this.ctx.storage.list<number>({
        prefix: "ticket:",
      });
      for (const [key, at] of tickets)
        if (Date.now() - at > 60000) await this.ctx.storage.delete(key);
      await this.persist();
      this.broadcast();
    });
  }
}
export class RateLimiter extends DurableObject<Env> {
  async fetch(req: Request) {
    const { action, limit } = (await req.json()) as {
      action: string;
      limit: number;
    };
    const key = `${action}:${Math.floor(Date.now() / 60000)}`;
    const count = ((await this.ctx.storage.get<number>(key)) || 0) + 1;
    await this.ctx.storage.put(key, count);
    if (!(await this.ctx.storage.getAlarm()))
      await this.ctx.storage.setAlarm(Date.now() + 120000);
    return json({ allowed: count <= limit }, count <= limit ? 200 : 429);
  }
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
