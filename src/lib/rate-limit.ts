import type { Sql } from "@/lib/db";

export interface LimitResult {
  limited: boolean;
  retryAfterSec: number;
  count: number;
}

/** Test and e2e runs may raise all limits at once (never in production). */
function scale(max: number): number {
  const m = Number(process.env.RATE_LIMIT_MULTIPLIER);
  return process.env.NODE_ENV !== "production" || process.env.APP_ENV === "test"
    ? Math.max(1, Math.round(max * (Number.isFinite(m) && m > 0 ? m : 1)))
    : max;
}

/** How many hits a key has in the window, without recording a new one. */
export async function countHits(sql: Sql, key: string, windowMs: number, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - windowMs);
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from app.rate_limit_hits where key = ${key} and at > ${since}`;
  return r?.n ?? 0;
}

export async function recordHit(sql: Sql, key: string, now = new Date()): Promise<void> {
  await sql`insert into app.rate_limit_hits (key, at) values (${key}, ${now})`;
}

/**
 * Fixed allowance per sliding window. Over the limit: nothing is recorded and the
 * caller answers 429 with the retry time. Nothing is ever locked permanently.
 */
export async function consume(sql: Sql, key: string, max: number, windowMs: number, now = new Date()): Promise<LimitResult> {
  const since = new Date(now.getTime() - windowMs);
  const [r] = await sql<{ n: number; oldest: Date | null }[]>`
    select count(*)::int as n, min(at) as oldest
    from app.rate_limit_hits where key = ${key} and at > ${since}`;
  const n = r?.n ?? 0;
  if (n >= scale(max)) {
    const oldest = r?.oldest ? new Date(r.oldest).getTime() : now.getTime();
    return { limited: true, retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now.getTime()) / 1000)), count: n };
  }
  await recordHit(sql, key, now);
  return { limited: false, retryAfterSec: 0, count: n + 1 };
}

export async function clearHits(sql: Sql, key: string): Promise<void> {
  await sql`delete from app.rate_limit_hits where key = ${key}`;
}

export async function purgeOldHits(sql: Sql, olderThanMs = 24 * 3600_000, now = new Date()): Promise<void> {
  await sql`delete from app.rate_limit_hits where at < ${new Date(now.getTime() - olderThanMs)}`;
}

export function retryMessage(sec: number): string {
  const min = Math.ceil(sec / 60);
  return min <= 1
    ? "Твърде много опити. Опитайте отново след около минута."
    : `Твърде много опити. Опитайте отново след ${min} минути.`;
}

export const LIMITS = {
  loginPerIp: { max: 10, windowMs: 15 * 60_000 },
  loginFailuresBeforeCaptcha: 3,
  loginFailuresPerAccount: { max: 10, windowMs: 15 * 60_000 },
  registerPerIp: { max: 5, windowMs: 60 * 60_000 },
  resetPerIp: { max: 5, windowMs: 60 * 60_000 },
  resetPerEmail: { max: 3, windowMs: 60 * 60_000 },
  twoFactorAttempts: 5,
  twoFactorPerUser: { max: 10, windowMs: 15 * 60_000 },
  contactPerIp: { max: 5, windowMs: 60 * 60_000 },
  bookingPerUser: { max: 30, windowMs: 10 * 60_000 },
  accountActionPerUser: { max: 20, windowMs: 15 * 60_000 },
};
