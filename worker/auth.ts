import { SignJWT, jwtVerify, createRemoteJWKSet } from "jose";
import { HttpError, type Env } from "./env";
const encoder = new TextEncoder();
export async function sign(
  env: Env,
  payload: Record<string, unknown>,
  expiry = "30d",
) {
  if (!env.GUEST_SECRET)
    throw new HttpError("Guest credentials are not configured.", 503);
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(encoder.encode(env.GUEST_SECRET));
}
export async function verify(env: Env, token: string) {
  try {
    return (
      await jwtVerify(token, encoder.encode(env.GUEST_SECRET), {
        algorithms: ["HS256"],
      })
    ).payload;
  } catch {
    throw new HttpError("Your session expired. Please reconnect.", 401);
  }
}
export async function guest(req: Request, env: Env) {
  const p = await verify(
    env,
    (req.headers.get("Authorization") || "").replace(/^Bearer /, ""),
  );
  if (p.kind !== "guest" || typeof p.sub !== "string")
    throw new HttpError("Guest session required.", 401);
  return p.sub;
}
export async function collector(req: Request, env: Env, body: string) {
  const stamp = req.headers.get("X-Timestamp") || "";
  const sig = req.headers.get("X-Signature") || "";
  if (
    !env.COLLECTOR_SECRET ||
    !/^\d+$/.test(stamp) ||
    Math.abs(Date.now() - Number(stamp)) > 300000 ||
    !/^[a-f0-9]{64}$/.test(sig)
  )
    throw new HttpError("Collector authentication failed.", 401);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.COLLECTOR_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = new Uint8Array(sig.match(/../g)!.map((n) => parseInt(n, 16)));
  if (
    !(await crypto.subtle.verify(
      "HMAC",
      key,
      bytes,
      encoder.encode(`${stamp}.${new URL(req.url).pathname}.${body}`),
    ))
  )
    throw new HttpError("Collector authentication failed.", 401);
}
const jwks = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
export async function admin(req: Request, env: Env) {
  if (
    env.DEV_DEMO === "true" &&
    ["localhost", "127.0.0.1"].includes(new URL(req.url).hostname)
  )
    return;
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD)
    throw new HttpError(
      "Configure Cloudflare Access before using administration.",
      503,
    );
  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  let keys = jwks.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    jwks.set(issuer, keys);
  }
  try {
    await jwtVerify(req.headers.get("Cf-Access-Jwt-Assertion") || "", keys, {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ["RS256"],
    });
  } catch {
    throw new HttpError("Administrator access required.", 403);
  }
}
export async function limited(
  req: Request,
  env: Env,
  action: string,
  limit: number,
  identity?: string,
) {
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(identity || ip),
  );
  const key = Array.from(new Uint8Array(digest))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
  const res = await env.LIMITER.get(env.LIMITER.idFromName(key)).fetch(
    "https://internal/limit",
    { method: "POST", body: JSON.stringify({ action, limit }) },
  );
  if (res.status === 429)
    throw new HttpError("Too many requests. Try again in a minute.", 429);
}
export async function challenge(req: Request, env: Env, token?: string) {
  if (!env.TURNSTILE_SECRET) return;
  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET,
    response: token || "",
    remoteip: req.headers.get("CF-Connecting-IP") || "",
  });
  const r = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body },
  );
  const result = (await r.json()) as { success: boolean };
  if (!result.success)
    throw new HttpError("Complete the verification challenge.", 403);
}
