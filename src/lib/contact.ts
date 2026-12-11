import { z } from "zod";
import { writeAudit, writeAuditSafe, type Ctx } from "@/lib/audit";
import { emailSchema, fullNameSchema, phoneSchema, type AuthDeps, type Fail } from "@/lib/auth/service";
import { withTx, type Sql } from "@/lib/db";
import { enqueueEmail } from "@/lib/email/outbox";
import { env } from "@/lib/env";
import { consume, LIMITS, retryMessage } from "@/lib/rate-limit";

export const TOPICS: Record<string, string> = {
  obshto: "Общ въпрос",
  klasove: "Класове и график",
  personalni: "Персонални тренировки",
  naem: "Наем на зала",
  sabitie: "Събития и рождени дни",
};

const schema = z.object({
  name: fullNameSchema,
  email: emailSchema,
  phone: phoneSchema.optional().default(""),
  topic: z.enum(Object.keys(TOPICS) as [string, ...string[]], { message: "Изберете тема." }),
  message: z.string().trim().min(10, "Съобщението е твърде кратко (поне 10 знака).").max(4000, "Съобщението е твърде дълго (до 4000 знака)."),
  consent: z.literal("on", { message: "Трябва да се съгласите с обработката на данните." }),
});

export async function submitContact(sql: Sql, ctx: Ctx, input: Record<string, unknown>, deps: Pick<AuthDeps, "verifyCaptcha" | "now">): Promise<{ ok: true } | Fail> {
  if (typeof input.website === "string" && input.website) {
    await writeAuditSafe(sql, ctx, { action: "contact.honeypot", result: "blocked", reason: "honeypot" });
    return { ok: true }; // silent: bots learn nothing
  }
  const limit = await consume(sql, `contact:ip:${ctx.ip ?? "?"}`, LIMITS.contactPerIp.max, LIMITS.contactPerIp.windowMs, deps.now());
  if (limit.limited) {
    await writeAuditSafe(sql, ctx, { action: "security.rate_limited", result: "blocked", reason: "contact_ip" });
    return { ok: false, error: "rate_limited", message: retryMessage(limit.retryAfterSec), status: 429 };
  }
  if (!(await deps.verifyCaptcha(input.captchaToken, "contact", ctx.ip))) {
    await writeAuditSafe(sql, ctx, { action: "auth.captcha.failed", result: "blocked", reason: "contact" });
    return { ok: false, error: "captcha", message: "Проверката срещу ботове не мина. Опитайте отново.", status: 403 };
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: "validation", message: i?.message ?? "Невалидни данни.", field: i?.path[0] ? String(i.path[0]) : undefined, status: 400 };
  }
  const d = parsed.data;
  await withTx(sql, async (tx) => {
    const [m] = await tx<{ id: string }[]>`
      insert into app.contact_messages (name, email, phone, topic, message)
      values (${d.name}, ${d.email}, ${d.phone ?? null}, ${d.topic}, ${d.message}) returning id`;
    await writeAudit(tx, ctx, { action: "contact.message.create", targetType: "contact_message", targetId: m.id, data: { email: d.email, topic: d.topic } });
    await enqueueEmail(tx, d.email, "contact_received", {});
    const studio = env().studioEmail;
    if (studio) await enqueueEmail(tx, studio, "contact_to_studio", { name: d.name, email: d.email, phone: d.phone, topic: TOPICS[d.topic], message: d.message });
  });
  return { ok: true };
}
