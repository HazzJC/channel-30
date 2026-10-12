export interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace;
  LIMITER: DurableObjectNamespace;
  GUEST_SECRET: string;
  COLLECTOR_SECRET: string;
  YOUTUBE_API_KEY: string;
  ALLOWED_ORIGINS: string;
  DEV_DEMO: string;
  CATALOGUE_TARGET: string;
  COVERAGE_TARGET?: string;
  /** New rooms allowed per rolling day (free-tier write budget). */
  ROOM_DAILY_CAP?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  TURNSTILE_SECRET?: string;
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}
export class HttpError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
