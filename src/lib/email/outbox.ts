import type { Sql } from "@/lib/db";

export type EmailTemplate =
  | "welcome"
  | "password_reset"
  | "password_changed"
  | "twofa_enabled"
  | "twofa_disabled"
  | "booking_confirmed"
  | "booking_waitlisted"
  | "booking_promoted"
  | "booking_cancelled"
  | "session_cancelled"
  | "booking_reminder"
  | "membership_requested"
  | "membership_activated"
  | "contact_received"
  | "contact_to_studio";

/**
 * Emails are written to an outbox in the same transaction as the change that causes
 * them, then sent by processOutbox(). A booking can't succeed without its email being
 * queued, and a mail-provider outage never breaks a booking.
 */
export async function enqueueEmail(
  sql: Sql,
  to: string,
  template: EmailTemplate,
  payload: Record<string, unknown>,
  sendAfter?: Date,
): Promise<void> {
  if (!to || to.endsWith("@deleted.invalid")) return;
  await sql`
    insert into app.email_outbox (to_email, template, payload, send_after)
    values (${to}, ${template}, ${sql.json(payload as never)}, ${sendAfter ?? new Date()})`;
}
