import { ALL_AI_GROUPS, TURNSTILE_TEST, type AiBotGroup } from "@/lib/security/core";

/** Reads configuration from the environment each time, so tests can change it. */
export function env() {
  const e = process.env;
  const production = e.NODE_ENV === "production" && e.APP_ENV !== "test";
  const groups = (e.AI_BOT_BLOCK ?? ALL_AI_GROUPS.join(","))
    .split(",")
    .map((g) => g.trim())
    .filter((g): g is AiBotGroup => (ALL_AI_GROUPS as string[]).includes(g));
  return {
    production,
    appEnv: e.APP_ENV ?? (production ? "production" : "development"),
    siteUrl: (e.SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    databaseUrl: e.DATABASE_URL ?? "",
    turnstileSiteKey: e.TURNSTILE_SITE_KEY ?? (production ? "" : TURNSTILE_TEST.siteKeyPass),
    turnstileSecretKey: e.TURNSTILE_SECRET_KEY ?? (production ? "" : TURNSTILE_TEST.secretPass),
    /** Local/e2e only: no Cloudflare calls, the widget posts a fixed test token. */
    turnstileFake: e.TURNSTILE_FAKE === "1",
    totpKey: e.TOTP_ENCRYPTION_KEY ?? "",
    sessionIdleMinutes: num(e.SESSION_IDLE_MINUTES, 30),
    sessionMaxHours: num(e.SESSION_MAX_HOURS, 8),
    aiBotBlock: groups,
    auditRetentionDays: num(e.AUDIT_RETENTION_DAYS, 365),
    breachCheck: e.PASSWORD_BREACH_CHECK !== "off",
    emailProvider: (e.EMAIL_PROVIDER ?? "log") as "log" | "resend",
    resendApiKey: e.RESEND_API_KEY ?? "",
    emailFrom: e.EMAIL_FROM ?? "Step Up with Plamy <no-reply@example.com>",
    studioEmail: e.STUDIO_EMAIL ?? "",
    cronSecret: e.CRON_SECRET ?? "",
    storageDriver: (e.STORAGE_DRIVER ?? (e.SUPABASE_URL ? "supabase" : "local")) as "local" | "supabase",
    supabaseUrl: (e.SUPABASE_URL ?? "").replace(/\/$/, ""),
    supabaseServiceKey: e.SUPABASE_SERVICE_ROLE_KEY ?? "",
    storageBucket: e.SUPABASE_STORAGE_BUCKET ?? "media",
  };
}

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Refuse to start in production when a setting that protects users is missing. */
export function productionConfigProblems(): string[] {
  const c = env();
  if (!c.production) return [];
  const problems: string[] = [];
  if (!c.databaseUrl) problems.push("DATABASE_URL is missing");
  if (!c.turnstileSiteKey || !c.turnstileSecretKey) problems.push("TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY are missing");
  if (c.turnstileFake) problems.push("TURNSTILE_FAKE must not be set in production");
  if (Buffer.from(c.totpKey, "base64").length !== 32) problems.push("TOTP_ENCRYPTION_KEY must be 32 random bytes in base64");
  if (!c.cronSecret || c.cronSecret.length < 24) problems.push("CRON_SECRET must be at least 24 characters");
  if (c.emailProvider === "resend" && !c.resendApiKey) problems.push("RESEND_API_KEY is missing");
  if (c.storageDriver === "supabase" && (!c.supabaseUrl || !c.supabaseServiceKey)) {
    problems.push("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are missing");
  }
  return problems;
}
