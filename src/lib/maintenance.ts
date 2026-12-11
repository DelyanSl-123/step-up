import { timingSafeEqual } from "node:crypto";
import type { Sql } from "postgres";
import { purgeAuditLog, systemCtx, writeAuditSafe } from "@/lib/audit";
import { expireMemberships } from "@/lib/booking/memberships";
import { sendReminders } from "@/lib/booking/service";
import { processOutbox } from "@/lib/email/sender";
import { env } from "@/lib/env";
import { purgeOldHits } from "@/lib/rate-limit";
import { sha256 } from "@/lib/security/core";

/** Bearer check for scheduled jobs. Compares hashes so the length is not leaked. */
export function cronAuthorized(header: string | null): boolean {
  const secret = env().cronSecret;
  if (!secret || secret.length < 24 || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(sha256(header.slice(7)), "hex");
  const b = Buffer.from(sha256(secret), "hex");
  return timingSafeEqual(a, b);
}

/** Deletes sessions and login tokens that can no longer be used. */
export async function purgeExpiredAuth(sql: Sql, now = new Date()): Promise<number> {
  const c = env();
  const idle = new Date(now.getTime() - c.sessionIdleMinutes * 60_000);
  const abs = new Date(now.getTime() - c.sessionMaxHours * 3600_000);
  const s = await sql`delete from app.sessions where last_seen_at < ${idle} or created_at < ${abs}`;
  const p = await sql`delete from app.pending_logins where expires_at < ${now}`;
  const r = await sql`delete from app.password_resets where expires_at < ${new Date(now.getTime() - 86_400_000)}`;
  return s.count + p.count + r.count;
}

export type Job = "frequent" | "daily";

/**
 * frequent (every 5 minutes): send queued emails, reminders for classes in the
 * next 24 hours. daily: expire visit cards, purge old audit rows, rate-limit
 * hits and expired sessions.
 */
export async function runJob(sql: Sql, job: Job): Promise<Record<string, number>> {
  if (job === "frequent") {
    const reminders = await sendReminders(sql);
    const out = await processOutbox(sql, undefined, 50);
    return { reminders, sent: out.sent, failed: out.failed };
  }
  const expired = await expireMemberships(sql);
  const auditPurged = await purgeAuditLog(sql, env().auditRetentionDays);
  await purgeOldHits(sql);
  const authPurged = await purgeExpiredAuth(sql);
  await writeAuditSafe(sql, systemCtx(), { action: "system.maintenance.daily", data: { expired, auditPurged, authPurged } });
  return { expired, auditPurged, authPurged };
}
