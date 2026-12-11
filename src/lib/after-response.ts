import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";
import { processOutbox } from "@/lib/email/sender";

/** Send queued emails once the response has gone out (the cron job is the safety net). */
export function flushEmailsLater() {
  after(async () => {
    try {
      await processOutbox(db());
    } catch (e) {
      console.error(JSON.stringify({ level: "error", msg: "outbox flush failed", error: e instanceof Error ? e.message : String(e) }));
    }
  });
}
