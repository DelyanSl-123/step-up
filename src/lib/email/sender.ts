import { withTx, type Sql } from "@/lib/db";
import { env } from "@/lib/env";
import { renderEmail } from "./templates";
import type { EmailTemplate } from "./outbox";

export interface Mail { to: string; subject: string; text: string; html: string }
export type Transport = (mail: Mail) => Promise<void>;

export function defaultTransport(): Transport {
  const c = env();
  if (c.emailProvider === "resend") {
    return async (mail) => {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${c.resendApiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: c.emailFrom, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`resend ${res.status}`);
    };
  }
  // Development: print only the template and a masked recipient (no personal data in logs).
  return async (mail) => {
    console.info(JSON.stringify({ level: "info", msg: "email (log provider)", to: mail.to.replace(/^(.).*@/, "$1***@"), subject: mail.subject }));
  };
}

/** Sends due emails; retries up to 5 times with growing delays. Safe to run in parallel. */
export async function processOutbox(sql: Sql, transport: Transport = defaultTransport(), limit = 20): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const rows = await withTx(sql, (tx) => tx<{ id: number; to_email: string; template: EmailTemplate; payload: Record<string, unknown>; attempts: number }[]>`
      update app.email_outbox set attempts = attempts + 1, send_after = now() + interval '2 minutes'
      where id in (
        select id from app.email_outbox where status = 'pending' and send_after <= now()
        order by id limit ${limit} for update skip locked)
      returning id, to_email, template, payload, attempts`);
  for (const r of rows) {
    try {
      const m = renderEmail(r.template, r.payload, env().siteUrl);
      await transport({ to: r.to_email, ...m });
      await sql`update app.email_outbox set status = 'sent', sent_at = now(), last_error = null where id = ${r.id}`;
      sent++;
    } catch (e) {
      failed++;
      const giveUp = r.attempts >= 5;
      await sql`
        update app.email_outbox set status = ${giveUp ? "failed" : "pending"},
          last_error = ${(e instanceof Error ? e.message : String(e)).slice(0, 300)},
          send_after = now() + make_interval(mins => ${2 ** r.attempts})
        where id = ${r.id}`;
    }
  }
  return { sent, failed };
}
