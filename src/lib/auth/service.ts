/**
 * Accounts, sign-in, sessions, 2FA and password reset.
 * Every function takes the database and the request context explicitly, so the same
 * code runs in server actions and in integration tests against a real Postgres.
 */
import { z } from "zod";
import { writeAudit, writeAuditSafe, type Ctx } from "@/lib/audit";
import { withTx, type Sql } from "@/lib/db";
import { env } from "@/lib/env";
import { enqueueEmail } from "@/lib/email/outbox";
import { consume, countHits, recordHit, clearHits, LIMITS, retryMessage } from "@/lib/rate-limit";
import {
  DUMMY_HASH_PROMISE,
  SESSION,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateToken,
  generateTotpSecret,
  hashPassword,
  isBreachedPassword,
  normalizeRecoveryCode,
  sessionRemainingMs,
  sessionState,
  sha256,
  shouldTouch,
  totpUri,
  verifyPassword,
  verifyTotp,
  verifyTurnstile,
  TURNSTILE_TEST,
  type SessionRow,
} from "@/lib/security/core";
import { passwordMessage, passwordProblems, PASSWORD_MESSAGES } from "./password";

/* ------------------------------------------------------------------ */
/* Types and dependencies                                             */
/* ------------------------------------------------------------------ */

export type Role = "customer" | "admin";

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  totp_enabled_at: Date | null;
  created_at: Date;
}

export interface Fail {
  ok: false;
  error: string;
  message: string;
  field?: string;
  status: number;
  retryAfterSec?: number;
  captchaRequired?: boolean;
}

export type CaptchaAction = "register" | "login" | "reset" | "contact";

export interface AuthDeps {
  now: () => Date;
  verifyCaptcha: (token: unknown, action: CaptchaAction, ip: string | null) => Promise<boolean>;
  isBreached: (password: string) => Promise<boolean | null>;
  totpKey: () => string;
  session: { idleMs: number; absoluteMs: number; touchEveryMs: number; warnBeforeMs: number };
}

export const FAKE_CAPTCHA_TOKEN = "fake-turnstile-pass";

export function defaultDeps(): AuthDeps {
  const c = env();
  return {
    now: () => new Date(),
    verifyCaptcha: async (token, action, ip) => {
      if (c.turnstileFake && !c.production) return token === FAKE_CAPTCHA_TOKEN;
      const r = await verifyTurnstile(token, {
        secret: c.turnstileSecretKey || TURNSTILE_TEST.secretFail,
        remoteIp: ip ?? undefined,
        expectedAction: action,
      });
      return r.ok;
    },
    isBreached: (pw) => (c.breachCheck ? isBreachedPassword(pw, "step-up-studio") : Promise.resolve(false)),
    totpKey: () => c.totpKey,
    session: {
      ...SESSION,
      idleMs: c.sessionIdleMinutes * 60_000,
      absoluteMs: c.sessionMaxHours * 3_600_000,
    },
  };
}

const USER_COLUMNS = "id, email, full_name, phone, role, totp_enabled_at, created_at";

function fail(error: string, message: string, extra: Partial<Fail> = {}): Fail {
  return { ok: false, error, message, status: 400, ...extra };
}

const GENERIC_LOGIN_ERROR = "Грешен имейл или парола.";
const CAPTCHA_ERROR = "Проверката срещу ботове не мина. Опитайте отново.";

/* ------------------------------------------------------------------ */
/* Validation                                                         */
/* ------------------------------------------------------------------ */

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Имейлът е твърде дълъг.")
  .pipe(z.email({ message: "Въведете валиден имейл." }));

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Въведете име (поне 2 знака).")
  .max(100, "Името е твърде дълго.")
  .refine((v) => !/[<>{}]/.test(v), "Името съдържа непозволени знаци.");

export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .refine((v) => v === "" || /^\+?[0-9]{6,15}$/.test(v), "Въведете телефон само с цифри, например +359888123456.")
  .transform((v) => (v === "" ? null : v));

const registerSchema = z.object({
  email: emailSchema,
  fullName: fullNameSchema,
  phone: phoneSchema.optional().default(""),
  password: z.string().max(1024),
  acceptTerms: z.literal(true, { message: "Трябва да приемете условията и политиката за поверителност." }),
});

function firstIssue(e: z.ZodError): { field?: string; message: string } {
  const i = e.issues[0];
  return { field: i?.path[0] ? String(i.path[0]) : undefined, message: i?.message ?? "Невалидни данни." };
}

/** Policy + breach check; returns a Fail or null. */
async function checkNewPassword(
  sql: Sql,
  ctx: Ctx,
  deps: AuthDeps,
  password: string,
  email: string,
  field = "password",
): Promise<Fail | null> {
  const msg = passwordMessage(passwordProblems(password, email));
  if (msg) return fail("weak_password", msg, { field });
  const breached = await deps.isBreached(password);
  if (breached === null) {
    await writeAuditSafe(sql, ctx, { action: "auth.password.breach_check_unavailable", result: "failure", reason: "hibp_unreachable" });
  }
  if (breached) return fail("breached_password", PASSWORD_MESSAGES.breached, { field });
  return null;
}

/* ------------------------------------------------------------------ */
/* Registration                                                       */
/* ------------------------------------------------------------------ */

export async function register(
  sql: Sql,
  ctx: Ctx,
  input: Record<string, unknown>,
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true; user: User; sessionToken: string } | Fail> {
  if (typeof input.website === "string" && input.website.length > 0) {
    await writeAuditSafe(sql, ctx, { action: "auth.register.honeypot", result: "blocked", reason: "honeypot" });
    return fail("invalid", "Заявката не може да бъде обработена.");
  }
  const limit = await consume(sql, `register:ip:${ctx.ip ?? "?"}`, LIMITS.registerPerIp.max, LIMITS.registerPerIp.windowMs, deps.now());
  if (limit.limited) {
    await writeAuditSafe(sql, ctx, { action: "security.rate_limited", result: "blocked", reason: "register_ip", data: { scope: "register" } });
    return fail("rate_limited", retryMessage(limit.retryAfterSec), { status: 429, retryAfterSec: limit.retryAfterSec });
  }
  if (!(await deps.verifyCaptcha(input.captchaToken, "register", ctx.ip))) {
    await writeAuditSafe(sql, ctx, { action: "auth.captcha.failed", result: "blocked", reason: "register" });
    return fail("captcha", CAPTCHA_ERROR, { status: 403, captchaRequired: true });
  }
  await writeAuditSafe(sql, ctx, { action: "auth.captcha.passed", data: { form: "register" } });

  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return fail("validation", firstIssue(parsed.error).message, { field: firstIssue(parsed.error).field });
  const { email, fullName, phone, password } = parsed.data;

  const weak = await checkNewPassword(sql, ctx, deps, password, email);
  if (weak) {
    await writeAuditSafe(sql, ctx, { action: "auth.register.rejected", result: "failure", reason: weak.error });
    return weak;
  }
  const passwordHash = await hashPassword(password);

  try {
    return await withTx(sql, async (tx) => {
      const [user] = await tx<User[]>`
        insert into app.users (email, password_hash, full_name, phone)
        values (${email}, ${passwordHash}, ${fullName}, ${phone ?? null})
        returning ${tx.unsafe(USER_COLUMNS)}`;
      await writeAudit(tx, ctx, {
        action: "auth.register.success",
        actorType: "user",
        actorId: user.id,
        targetType: "user",
        targetId: user.id,
        data: { email, full_name: fullName, phone },
      });
      await enqueueEmail(tx, email, "welcome", { name: fullName });
      const sessionToken = await createSession(tx, { ...ctx, actorType: "user", actorId: user.id }, user.id, deps);
      return { ok: true as const, user, sessionToken };
    });
  } catch (e) {
    if (typeof e === "object" && e && "code" in e && (e as { code: string }).code === "23505") {
      await writeAuditSafe(sql, ctx, { action: "auth.register.rejected", result: "failure", reason: "email_taken" });
      return fail("email_taken", "Вече има профил с този имейл. Влезте или използвайте „Забравена парола“.", { field: "email", status: 409 });
    }
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Sign-in                                                            */
/* ------------------------------------------------------------------ */

export async function captchaRequiredFor(sql: Sql, email: string, ip: string | null, deps: AuthDeps = defaultDeps()): Promise<boolean> {
  const now = deps.now();
  const byAccount = await countHits(sql, `loginfail:acct:${email.trim().toLowerCase()}`, 15 * 60_000, now);
  const byIp = await countHits(sql, `loginfail:ip:${ip ?? "?"}`, 15 * 60_000, now);
  return byAccount >= LIMITS.loginFailuresBeforeCaptcha || byIp >= LIMITS.loginFailuresBeforeCaptcha;
}

export type LoginResult =
  | { ok: true; kind: "session"; user: User; sessionToken: string }
  | { ok: true; kind: "pending_2fa"; pendingToken: string }
  | Fail;

export async function login(
  sql: Sql,
  ctx: Ctx,
  input: { email?: unknown; password?: unknown; captchaToken?: unknown; next?: string | null },
  deps: AuthDeps = defaultDeps(),
): Promise<LoginResult> {
  const now = deps.now();
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase().slice(0, 254) : "";
  const password = typeof input.password === "string" ? input.password.slice(0, 1024) : "";
  await writeAuditSafe(sql, ctx, { action: "auth.login.attempt", data: { email } });

  const ipLimit = await consume(sql, `login:ip:${ctx.ip ?? "?"}`, LIMITS.loginPerIp.max, LIMITS.loginPerIp.windowMs, now);
  const acctFails = await countHits(sql, `loginfail:acct:${email}`, LIMITS.loginFailuresPerAccount.windowMs, now);
  if (ipLimit.limited || acctFails >= LIMITS.loginFailuresPerAccount.max * scaleForTests()) {
    await writeAuditSafe(sql, ctx, { action: "security.rate_limited", result: "blocked", reason: ipLimit.limited ? "login_ip" : "login_account", data: { email } });
    const retry = ipLimit.limited ? ipLimit.retryAfterSec : 15 * 60;
    return fail("rate_limited", retryMessage(retry), { status: 429, retryAfterSec: retry });
  }

  if (await captchaRequiredFor(sql, email, ctx.ip, deps)) {
    const ok = await deps.verifyCaptcha(input.captchaToken, "login", ctx.ip);
    await writeAuditSafe(sql, ctx, { action: ok ? "auth.captcha.passed" : "auth.captcha.failed", result: ok ? "success" : "blocked", data: { form: "login", email } });
    if (!ok) return fail("captcha", CAPTCHA_ERROR, { status: 403, captchaRequired: true });
  }

  if (!email || !password) return fail("validation", "Въведете имейл и парола.");

  const [row] = await sql<(User & { password_hash: string; deleted_at: Date | null })[]>`
    select ${sql.unsafe(USER_COLUMNS)}, password_hash, deleted_at from app.users where email = ${email}`;
  const usable = row && !row.deleted_at;
  const verified = await verifyPassword(password, usable ? row.password_hash : await DUMMY_HASH_PROMISE);
  if (!usable || !verified.ok) {
    await recordHit(sql, `loginfail:acct:${email}`, now);
    await recordHit(sql, `loginfail:ip:${ctx.ip ?? "?"}`, now);
    await writeAuditSafe(sql, ctx, {
      action: "auth.login.wrong_password",
      result: "failure",
      reason: usable ? "wrong_password" : "unknown_email",
      actorId: usable ? row.id : null,
      data: { email },
    });
    return fail("invalid_credentials", GENERIC_LOGIN_ERROR, {
      status: 401,
      captchaRequired: await captchaRequiredFor(sql, email, ctx.ip, deps),
    });
  }

  const user: User = stripUser(row);
  const uctx: Ctx = { ...ctx, actorType: user.role === "admin" ? "admin" : "user", actorId: user.id };
  if (verified.needsRehash) {
    await sql`update app.users set password_hash = ${await hashPassword(password)}, updated_at = now() where id = ${user.id}`;
    await writeAuditSafe(sql, uctx, { action: "auth.password.rehashed", targetType: "user", targetId: user.id });
  }
  await clearHits(sql, `loginfail:acct:${email}`);
  await writeAuditSafe(sql, uctx, { action: "auth.login.password_ok", targetType: "user", targetId: user.id });

  if (user.totp_enabled_at) {
    const { token, hash } = generateToken();
    await sql`
      insert into app.pending_logins (token_hash, user_id, next_path, expires_at)
      values (${hash}, ${user.id}, ${safeNextPath(input.next ?? null)}, ${new Date(now.getTime() + 5 * 60_000)})`;
    await writeAuditSafe(sql, uctx, { action: "auth.2fa.pending", targetType: "user", targetId: user.id });
    return { ok: true, kind: "pending_2fa", pendingToken: token };
  }
  const sessionToken = await createSession(sql, uctx, user.id, deps);
  return { ok: true, kind: "session", user, sessionToken };
}

function scaleForTests(): number {
  const m = Number(process.env.RATE_LIMIT_MULTIPLIER);
  return process.env.NODE_ENV !== "production" && Number.isFinite(m) && m > 0 ? m : 1;
}

function stripUser<T extends User>(row: T): User {
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    phone: row.phone,
    role: row.role,
    totp_enabled_at: row.totp_enabled_at,
    created_at: row.created_at,
  };
}

/** Only same-site relative paths, so "next" can't become an open redirect. */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || typeof next !== "string") return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.length > 300) return null;
  if (/[\r\n]/.test(next)) return null;
  return next;
}

export async function pendingLoginValid(sql: Sql, pendingToken: string | undefined, deps: AuthDeps = defaultDeps()): Promise<boolean> {
  if (!pendingToken) return false;
  const [p] = await sql<{ expires_at: Date }[]>`
    select expires_at from app.pending_logins where token_hash = ${sha256(pendingToken)}`;
  return !!p && new Date(p.expires_at).getTime() > deps.now().getTime();
}

/** Second step: a 6-digit code from the authenticator app or a recovery code. */
export async function verifySecondFactor(
  sql: Sql,
  ctx: Ctx,
  pendingToken: string | undefined,
  code: unknown,
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true; user: User; sessionToken: string; next: string | null } | Fail> {
  const now = deps.now();
  const expired = fail("pending_expired", "Времето за код изтече. Влезте отново с имейл и парола.", { status: 401 });
  if (!pendingToken) return expired;
  const tokenHash = sha256(pendingToken);
  const [p] = await sql<{ user_id: string; attempts: number; expires_at: Date; next_path: string | null }[]>`
    select user_id, attempts, expires_at, next_path from app.pending_logins where token_hash = ${tokenHash}`;
  if (!p) return expired;
  if (new Date(p.expires_at).getTime() <= now.getTime()) {
    await sql`delete from app.pending_logins where token_hash = ${tokenHash}`;
    await writeAuditSafe(sql, ctx, { action: "auth.2fa.expired", result: "failure", actorId: p.user_id });
    return expired;
  }
  const userLimit = await consume(sql, `2fa:user:${p.user_id}`, LIMITS.twoFactorPerUser.max, LIMITS.twoFactorPerUser.windowMs, now);
  if (userLimit.limited) {
    await writeAuditSafe(sql, ctx, { action: "security.rate_limited", result: "blocked", reason: "2fa_user", actorId: p.user_id });
    return fail("rate_limited", retryMessage(userLimit.retryAfterSec), { status: 429, retryAfterSec: userLimit.retryAfterSec });
  }

  const [u] = await sql<(User & { totp_secret_enc: string | null; totp_last_step: number | null })[]>`
    select ${sql.unsafe(USER_COLUMNS)}, totp_secret_enc, totp_last_step from app.users where id = ${p.user_id}`;
  if (!u || !u.totp_secret_enc) return expired;
  const uctx: Ctx = { ...ctx, actorType: u.role === "admin" ? "admin" : "user", actorId: u.id };
  const raw = typeof code === "string" ? code.trim() : "";

  let ok = false;
  let method: "totp" | "recovery" = "totp";
  if (/^[\d\s]+$/.test(raw)) {
    const secret = decryptTotp(u.totp_secret_enc, deps);
    const step = verifyTotp(secret, raw, u.totp_last_step, now.getTime());
    if (step !== null) {
      // Conditional update: a parallel request can't use the same step twice.
      const updated = await sql`
        update app.users set totp_last_step = ${step}
        where id = ${u.id} and (totp_last_step is null or totp_last_step < ${step})`;
      ok = updated.count === 1;
    }
  } else if (raw.length >= 8 && raw.length <= 20) {
    method = "recovery";
    const used = await sql`
      update app.recovery_codes set used_at = now()
      where user_id = ${u.id} and code_hash = ${sha256(normalizeRecoveryCode(raw))} and used_at is null`;
    ok = used.count === 1;
    if (ok) await writeAuditSafe(sql, uctx, { action: "auth.recovery_code.used", targetType: "user", targetId: u.id });
  }

  if (!ok) {
    const [left] = await sql<{ attempts: number }[]>`
      update app.pending_logins set attempts = attempts + 1 where token_hash = ${tokenHash} returning attempts`;
    await writeAuditSafe(sql, uctx, { action: "auth.2fa.wrong_code", result: "failure", reason: method, data: { attempt: left?.attempts ?? null } });
    if (!left || left.attempts >= LIMITS.twoFactorAttempts) {
      await sql`delete from app.pending_logins where token_hash = ${tokenHash}`;
      return fail("too_many_codes", "Твърде много грешни кодове. Влезте отново с имейл и парола.", { status: 401 });
    }
    return fail("wrong_code", "Кодът не е верен или вече е използван. Опитайте с нов код.", { field: "code", status: 401 });
  }

  await sql`delete from app.pending_logins where token_hash = ${tokenHash}`;
  await writeAuditSafe(sql, uctx, { action: "auth.2fa.ok", targetType: "user", targetId: u.id, data: { method } });
  const sessionToken = await createSession(sql, uctx, u.id, deps);
  return { ok: true, user: stripUser(u), sessionToken, next: p.next_path };
}

function decryptTotp(enc: string, deps: AuthDeps): string {
  try {
    return decryptSecret(enc, deps.totpKey());
  } catch {
    // Wrong or missing key: fail closed with a clear server-side error, never bypass.
    throw new TotpKeyError();
  }
}

export class TotpKeyError extends Error {
  constructor() {
    super("TOTP_ENCRYPTION_KEY is missing or does not match the stored secrets");
    this.name = "TotpKeyError";
  }
}

/* ------------------------------------------------------------------ */
/* Sessions                                                           */
/* ------------------------------------------------------------------ */

/** New random id every time (sign-in, 2FA, password change) – prevents session fixation. */
export async function createSession(sql: Sql, ctx: Ctx, userId: string, deps: AuthDeps = defaultDeps()): Promise<string> {
  const now = deps.now();
  const { token, hash } = generateToken();
  // Housekeeping: drop this user's expired sessions.
  await sql`
    delete from app.sessions where user_id = ${userId}
      and (last_seen_at < ${new Date(now.getTime() - deps.session.idleMs)}
        or created_at < ${new Date(now.getTime() - deps.session.absoluteMs)})`;
  await sql`
    insert into app.sessions (id_hash, user_id, created_at, last_seen_at, ip, user_agent)
    values (${hash}, ${userId}, ${now}, ${now}, ${ctx.ip}, ${ctx.userAgent?.slice(0, 300) ?? null})`;
  await writeAuditSafe(sql, { ...ctx, sessionRef: hash.slice(0, 12) }, {
    action: "auth.session.created",
    actorId: userId,
    targetType: "user",
    targetId: userId,
  });
  return token;
}

export type SessionLookup =
  | { status: "none" }
  | { status: "expired"; reason: "idle" | "absolute" }
  | { status: "active"; user: User; sessionRef: string; idHash: string; remainingMs: number; createdAt: Date };

/**
 * Checks the cookie value on every request. Expired → the row is deleted and logged.
 * Activity extends the idle window at most once a minute; background polling never does.
 */
export async function resolveSession(
  sql: Sql,
  token: string | undefined,
  opts: { background?: boolean; ctx?: Ctx } = {},
  deps: AuthDeps = defaultDeps(),
): Promise<SessionLookup> {
  if (!token || token.length > 200) return { status: "none" };
  const now = deps.now().getTime();
  const idHash = sha256(token);
  const [s] = await sql<{ user_id: string; created_at: Date; last_seen_at: Date }[]>`
    select user_id, created_at, last_seen_at from app.sessions where id_hash = ${idHash}`;
  if (!s) return { status: "none" };
  const row: SessionRow = {
    idHash,
    userId: s.user_id,
    createdAt: new Date(s.created_at).getTime(),
    lastSeenAt: new Date(s.last_seen_at).getTime(),
  };
  const state = sessionState(row, now, deps.session);
  if (state !== "active") {
    await sql`delete from app.sessions where id_hash = ${idHash}`;
    const reason = state === "idle_expired" ? "idle" : "absolute";
    if (opts.ctx) {
      await writeAuditSafe(sql, { ...opts.ctx, sessionRef: idHash.slice(0, 12) }, {
        action: "auth.session.expired",
        actorType: "user",
        actorId: s.user_id,
        reason,
      });
    }
    return { status: "expired", reason };
  }
  if (!opts.background && shouldTouch(row, now, deps.session)) {
    await sql`update app.sessions set last_seen_at = ${new Date(now)} where id_hash = ${idHash}`;
    row.lastSeenAt = now;
  }
  const [u] = await sql<User[]>`
    select ${sql.unsafe(USER_COLUMNS)} from app.users where id = ${s.user_id} and deleted_at is null`;
  if (!u) {
    await sql`delete from app.sessions where id_hash = ${idHash}`;
    return { status: "none" };
  }
  return {
    status: "active",
    user: u,
    sessionRef: idHash.slice(0, 12),
    idHash,
    remainingMs: sessionRemainingMs(row, now, deps.session),
    createdAt: new Date(row.createdAt),
  };
}

/** "Stay signed in" button: an explicit touch. */
export async function touchSession(sql: Sql, token: string | undefined, deps: AuthDeps = defaultDeps()): Promise<boolean> {
  if (!token) return false;
  const r = await resolveSession(sql, token, {}, deps);
  if (r.status !== "active") return false;
  await sql`update app.sessions set last_seen_at = ${deps.now()} where id_hash = ${r.idHash}`;
  return true;
}

export async function logout(sql: Sql, ctx: Ctx, token: string | undefined): Promise<void> {
  if (!token) return;
  const idHash = sha256(token);
  const [s] = await sql<{ user_id: string }[]>`delete from app.sessions where id_hash = ${idHash} returning user_id`;
  if (s) await writeAuditSafe(sql, { ...ctx, sessionRef: idHash.slice(0, 12) }, { action: "auth.logout", actorId: s.user_id });
}

export interface SessionInfo {
  ref: string;
  created_at: Date;
  last_seen_at: Date;
  ip: string | null;
  user_agent: string | null;
  current: boolean;
}

export async function listSessions(sql: Sql, userId: string, currentIdHash: string): Promise<SessionInfo[]> {
  const rows = await sql<{ id_hash: string; created_at: Date; last_seen_at: Date; ip: string | null; user_agent: string | null }[]>`
    select id_hash, created_at, last_seen_at, ip, user_agent from app.sessions
    where user_id = ${userId} order by last_seen_at desc`;
  return rows.map((r) => ({
    ref: r.id_hash.slice(0, 12),
    created_at: r.created_at,
    last_seen_at: r.last_seen_at,
    ip: r.ip,
    user_agent: r.user_agent,
    current: r.id_hash === currentIdHash,
  }));
}

/** End one session by its public reference (first 12 hex chars of the hash). */
export async function endSessionByRef(sql: Sql, ctx: Ctx, userId: string, ref: string): Promise<boolean> {
  if (!/^[0-9a-f]{12}$/.test(ref)) return false;
  const r = await sql`delete from app.sessions where user_id = ${userId} and left(id_hash, 12) = ${ref}`;
  if (r.count > 0) await writeAuditSafe(sql, ctx, { action: "auth.session.ended_by_user", targetType: "user", targetId: userId, data: { ref } });
  return r.count > 0;
}

export async function endOtherSessions(sql: Sql, ctx: Ctx, userId: string, keepIdHash: string | null, action = "auth.session.ended_others"): Promise<number> {
  const r = keepIdHash
    ? await sql`delete from app.sessions where user_id = ${userId} and id_hash <> ${keepIdHash}`
    : await sql`delete from app.sessions where user_id = ${userId}`;
  await writeAuditSafe(sql, ctx, { action, targetType: "user", targetId: userId, data: { count: r.count } });
  return r.count;
}

/* ------------------------------------------------------------------ */
/* Password change and reset                                          */
/* ------------------------------------------------------------------ */

async function checkCurrentPassword(sql: Sql, userId: string, password: unknown): Promise<boolean> {
  const [u] = await sql<{ password_hash: string }[]>`select password_hash from app.users where id = ${userId}`;
  if (!u || typeof password !== "string") return false;
  return (await verifyPassword(password.slice(0, 1024), u.password_hash)).ok;
}

/** Requires the current password; ends all other sessions and rotates the current one. */
export async function changePassword(
  sql: Sql,
  ctx: Ctx,
  userId: string,
  currentIdHash: string,
  input: { current?: unknown; next?: unknown },
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true; sessionToken: string } | Fail> {
  const limit = await consume(sql, `acct:${userId}`, LIMITS.accountActionPerUser.max, LIMITS.accountActionPerUser.windowMs, deps.now());
  if (limit.limited) return fail("rate_limited", retryMessage(limit.retryAfterSec), { status: 429 });
  if (!(await checkCurrentPassword(sql, userId, input.current))) {
    await writeAuditSafe(sql, ctx, { action: "auth.password.change_failed", result: "failure", reason: "wrong_current_password" });
    return fail("wrong_password", "Текущата парола не е вярна.", { field: "current", status: 401 });
  }
  const next = typeof input.next === "string" ? input.next : "";
  const [u] = await sql<{ email: string }[]>`select email from app.users where id = ${userId}`;
  const weak = await checkNewPassword(sql, ctx, deps, next, u.email, "next");
  if (weak) return weak;
  const hash = await hashPassword(next);
  const token = await withTx(sql, async (tx) => {
    await tx`update app.users set password_hash = ${hash}, updated_at = now() where id = ${userId}`;
    await writeAudit(tx, ctx, { action: "auth.password.changed", targetType: "user", targetId: userId, data: { password: "changed" } });
    await tx`delete from app.sessions where user_id = ${userId}`;
    await enqueueEmail(tx, u.email, "password_changed", {});
    return createSession(tx, ctx, userId, deps);
  });
  void currentIdHash;
  return { ok: true, sessionToken: token };
}

/** Same answer whether or not the email exists. */
export async function requestPasswordReset(
  sql: Sql,
  ctx: Ctx,
  input: { email?: unknown; captchaToken?: unknown; website?: unknown },
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true } | Fail> {
  if (typeof input.website === "string" && input.website) return { ok: true };
  const now = deps.now();
  const ipLimit = await consume(sql, `reset:ip:${ctx.ip ?? "?"}`, LIMITS.resetPerIp.max, LIMITS.resetPerIp.windowMs, now);
  if (ipLimit.limited) {
    await writeAuditSafe(sql, ctx, { action: "security.rate_limited", result: "blocked", reason: "reset_ip" });
    return fail("rate_limited", retryMessage(ipLimit.retryAfterSec), { status: 429 });
  }
  if (!(await deps.verifyCaptcha(input.captchaToken, "reset", ctx.ip))) {
    await writeAuditSafe(sql, ctx, { action: "auth.captcha.failed", result: "blocked", reason: "reset" });
    return fail("captcha", CAPTCHA_ERROR, { status: 403 });
  }
  const parsed = emailSchema.safeParse(input.email);
  if (!parsed.success) return fail("validation", "Въведете валиден имейл.", { field: "email" });
  const email = parsed.data;
  await writeAuditSafe(sql, ctx, { action: "auth.reset.requested", data: { email } });

  const emailLimit = await consume(sql, `reset:email:${email}`, LIMITS.resetPerEmail.max, LIMITS.resetPerEmail.windowMs, now);
  const [u] = await sql<{ id: string; full_name: string }[]>`
    select id, full_name from app.users where email = ${email} and deleted_at is null`;
  if (!u || emailLimit.limited) return { ok: true };

  const { token, hash } = generateToken();
  await withTx(sql, async (tx) => {
    // A newer request invalidates older links.
    await tx`update app.password_resets set used_at = now() where user_id = ${u.id} and used_at is null`;
    await tx`
      insert into app.password_resets (token_hash, user_id, created_at, expires_at)
      values (${hash}, ${u.id}, ${now}, ${new Date(now.getTime() + 45 * 60_000)})`;
    await enqueueEmail(tx, email, "password_reset", { name: u.full_name, url: `${env().siteUrl}/nova-parola?token=${token}` });
  });
  return { ok: true };
}

export async function resetTokenValid(sql: Sql, token: string | undefined, deps: AuthDeps = defaultDeps()): Promise<boolean> {
  if (!token || token.length > 100) return false;
  const [r] = await sql<{ expires_at: Date; used_at: Date | null }[]>`
    select expires_at, used_at from app.password_resets where token_hash = ${sha256(token)}`;
  return !!r && !r.used_at && new Date(r.expires_at).getTime() > deps.now().getTime();
}

/** Single use; ends every session; 2FA stays on. */
export async function resetPassword(
  sql: Sql,
  ctx: Ctx,
  input: { token?: unknown; password?: unknown },
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true } | Fail> {
  const invalid = fail("invalid_token", "Линкът е невалиден или е изтекъл. Поискайте нов.", { status: 400 });
  const token = typeof input.token === "string" ? input.token : "";
  if (!token || token.length > 100) return invalid;
  const hash = sha256(token);
  const [r] = await sql<{ user_id: string; expires_at: Date; used_at: Date | null; email: string }[]>`
    select pr.user_id, pr.expires_at, pr.used_at, u.email
    from app.password_resets pr join app.users u on u.id = pr.user_id
    where pr.token_hash = ${hash}`;
  if (!r || r.used_at || new Date(r.expires_at).getTime() <= deps.now().getTime()) {
    await writeAuditSafe(sql, ctx, { action: "auth.reset.link_rejected", result: "failure", reason: !r ? "unknown" : r.used_at ? "used" : "expired" });
    return invalid;
  }
  await writeAuditSafe(sql, ctx, { action: "auth.reset.link_opened", actorType: "user", actorId: r.user_id });
  const password = typeof input.password === "string" ? input.password : "";
  const weak = await checkNewPassword(sql, ctx, deps, password, r.email);
  if (weak) return weak;
  const pwHash = await hashPassword(password);
  return withTx(sql, async (tx) => {
    const used = await tx`update app.password_resets set used_at = now() where token_hash = ${hash} and used_at is null`;
    if (used.count !== 1) return invalid;
    await tx`update app.users set password_hash = ${pwHash}, updated_at = now() where id = ${r.user_id}`;
    await tx`delete from app.sessions where user_id = ${r.user_id}`;
    await writeAudit(tx, { ...ctx, actorType: "user", actorId: r.user_id }, {
      action: "auth.reset.password_set",
      targetType: "user",
      targetId: r.user_id,
      data: { password: "changed", sessions_ended: true },
    });
    await enqueueEmail(tx, r.email, "password_changed", {});
    return { ok: true as const };
  });
}

/* ------------------------------------------------------------------ */
/* Two-factor authentication                                          */
/* ------------------------------------------------------------------ */

export async function startTotpEnrollment(
  sql: Sql,
  ctx: Ctx,
  userId: string,
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true; secret: string; uri: string } | Fail> {
  const [u] = await sql<{ email: string; totp_enabled_at: Date | null }[]>`
    select email, totp_enabled_at from app.users where id = ${userId}`;
  if (!u) return fail("not_found", "Профилът не е намерен.", { status: 404 });
  if (u.totp_enabled_at) return fail("already_enabled", "Двуфакторното влизане вече е включено.");
  const secret = generateTotpSecret();
  let enc: string;
  try {
    enc = encryptSecret(secret, deps.totpKey());
  } catch {
    throw new TotpKeyError();
  }
  // Stored encrypted but not enabled until the user proves the app works.
  await sql`update app.users set totp_secret_enc = ${enc}, totp_last_step = null where id = ${userId}`;
  await writeAuditSafe(sql, ctx, { action: "auth.2fa.enroll_started", targetType: "user", targetId: userId });
  return { ok: true, secret, uri: totpUri(secret, "Step Up with Plamy", u.email) };
}

export async function confirmTotpEnrollment(
  sql: Sql,
  ctx: Ctx,
  userId: string,
  code: unknown,
  deps: AuthDeps = defaultDeps(),
): Promise<{ ok: true; recoveryCodes: string[] } | Fail> {
  const limit = await consume(sql, `2fa:user:${userId}`, LIMITS.twoFactorPerUser.max, LIMITS.twoFactorPerUser.windowMs, deps.now());
  if (limit.limited) return fail("rate_limited", retryMessage(limit.retryAfterSec), { status: 429 });
  const [u] = await sql<{ totp_secret_enc: string | null; totp_enabled_at: Date | null; email: string }[]>`
    select totp_secret_enc, totp_enabled_at, email from app.users where id = ${userId}`;
  if (!u?.totp_secret_enc || u.totp_enabled_at) return fail("not_started", "Започнете включването отначало.");
  const step = verifyTotp(decryptTotp(u.totp_secret_enc, deps), typeof code === "string" ? code : "", null, deps.now().getTime());
  if (step === null) {
    await writeAuditSafe(sql, ctx, { action: "auth.2fa.enroll_wrong_code", result: "failure" });
    return fail("wrong_code", "Кодът не е верен. Проверете часа на телефона и опитайте с нов код.", { field: "code" });
  }
  const { codes, hashes } = generateRecoveryCodes(10);
  await withTx(sql, async (tx) => {
    await tx`update app.users set totp_enabled_at = now(), totp_last_step = ${step} where id = ${userId}`;
    await tx`delete from app.recovery_codes where user_id = ${userId}`;
    for (const h of hashes) await tx`insert into app.recovery_codes (user_id, code_hash) values (${userId}, ${h})`;
    await writeAudit(tx, ctx, { action: "auth.2fa.enabled", targetType: "user", targetId: userId, data: { recovery_codes: hashes.length } });
    await enqueueEmail(tx, u.email, "twofa_enabled", {});
  });
  return { ok: true, recoveryCodes: codes };
}

async function checkPasswordAndCode(sql: Sql, userId: string, password: unknown, code: unknown, deps: AuthDeps): Promise<boolean> {
  if (!(await checkCurrentPassword(sql, userId, password))) return false;
  const [u] = await sql<{ totp_secret_enc: string | null; totp_last_step: number | null }[]>`
    select totp_secret_enc, totp_last_step from app.users where id = ${userId} and totp_enabled_at is not null`;
  if (!u?.totp_secret_enc) return false;
  const step = verifyTotp(decryptTotp(u.totp_secret_enc, deps), typeof code === "string" ? code : "", u.totp_last_step, deps.now().getTime());
  if (step === null) return false;
  const r = await sql`update app.users set totp_last_step = ${step} where id = ${userId} and (totp_last_step is null or totp_last_step < ${step})`;
  return r.count === 1;
}

export async function disableTotp(sql: Sql, ctx: Ctx, userId: string, input: { password?: unknown; code?: unknown }, deps: AuthDeps = defaultDeps()): Promise<{ ok: true } | Fail> {
  const limit = await consume(sql, `2fa:user:${userId}`, LIMITS.twoFactorPerUser.max, LIMITS.twoFactorPerUser.windowMs, deps.now());
  if (limit.limited) return fail("rate_limited", retryMessage(limit.retryAfterSec), { status: 429 });
  const [u] = await sql<{ role: Role; email: string }[]>`select role, email from app.users where id = ${userId}`;
  if (u?.role === "admin") return fail("admin_requires_2fa", "Администраторските профили трябва да имат включено двуфакторно влизане.");
  if (!(await checkPasswordAndCode(sql, userId, input.password, input.code, deps))) {
    await writeAuditSafe(sql, ctx, { action: "auth.2fa.disable_failed", result: "failure" });
    return fail("wrong_credentials", "Паролата или кодът не са верни.", { status: 401 });
  }
  await withTx(sql, async (tx) => {
    await tx`update app.users set totp_enabled_at = null, totp_secret_enc = null, totp_last_step = null where id = ${userId}`;
    await tx`delete from app.recovery_codes where user_id = ${userId}`;
    await writeAudit(tx, ctx, { action: "auth.2fa.disabled", targetType: "user", targetId: userId });
    await enqueueEmail(tx, u.email, "twofa_disabled", {});
  });
  return { ok: true };
}

export async function regenerateRecoveryCodes(sql: Sql, ctx: Ctx, userId: string, input: { password?: unknown; code?: unknown }, deps: AuthDeps = defaultDeps()): Promise<{ ok: true; recoveryCodes: string[] } | Fail> {
  const limit = await consume(sql, `2fa:user:${userId}`, LIMITS.twoFactorPerUser.max, LIMITS.twoFactorPerUser.windowMs, deps.now());
  if (limit.limited) return fail("rate_limited", retryMessage(limit.retryAfterSec), { status: 429 });
  if (!(await checkPasswordAndCode(sql, userId, input.password, input.code, deps))) {
    await writeAuditSafe(sql, ctx, { action: "auth.recovery_codes.regenerate_failed", result: "failure" });
    return fail("wrong_credentials", "Паролата или кодът не са верни.", { status: 401 });
  }
  const { codes, hashes } = generateRecoveryCodes(10);
  await withTx(sql, async (tx) => {
    await tx`delete from app.recovery_codes where user_id = ${userId}`;
    for (const h of hashes) await tx`insert into app.recovery_codes (user_id, code_hash) values (${userId}, ${h})`;
    await writeAudit(tx, ctx, { action: "auth.recovery_codes.regenerated", targetType: "user", targetId: userId });
  });
  return { ok: true, recoveryCodes: codes };
}

export async function recoveryCodesLeft(sql: Sql, userId: string): Promise<number> {
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from app.recovery_codes where user_id = ${userId} and used_at is null`;
  return r?.n ?? 0;
}

/* ------------------------------------------------------------------ */
/* Profile                                                            */
/* ------------------------------------------------------------------ */

const profileSchema = z.object({ fullName: fullNameSchema, phone: phoneSchema.optional().default("") });

export async function updateProfile(sql: Sql, ctx: Ctx, userId: string, input: Record<string, unknown>): Promise<{ ok: true } | Fail> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fail("validation", firstIssue(parsed.error).message, { field: firstIssue(parsed.error).field });
  await withTx(sql, async (tx) => {
    const [before] = await tx<{ full_name: string; phone: string | null }[]>`select full_name, phone from app.users where id = ${userId} for update`;
    await tx`update app.users set full_name = ${parsed.data.fullName}, phone = ${parsed.data.phone ?? null}, updated_at = now() where id = ${userId}`;
    const { auditDiff } = await import("@/lib/security/core");
    await writeAudit(tx, ctx, {
      action: "user.profile.update",
      targetType: "user",
      targetId: userId,
      data: auditDiff(before, { full_name: parsed.data.fullName, phone: parsed.data.phone ?? null }),
    });
  });
  return { ok: true };
}

/** GDPR: anonymize the account, cancel future bookings, end all sessions. */
export async function deleteAccount(sql: Sql, ctx: Ctx, userId: string, password: unknown): Promise<{ ok: true } | Fail> {
  if (!(await checkCurrentPassword(sql, userId, password))) {
    await writeAuditSafe(sql, ctx, { action: "user.account.delete_failed", result: "failure", reason: "wrong_password" });
    return fail("wrong_password", "Паролата не е вярна.", { field: "password", status: 401 });
  }
  const [u] = await sql<{ role: Role }[]>`select role from app.users where id = ${userId}`;
  if (u?.role === "admin") return fail("admin", "Администраторски профил не може да бъде изтрит оттук.");
  await withTx(sql, async (tx) => {
    const freed = await tx<{ session_id: string }[]>`
      with old as (
        select id, status as was from app.bookings
        where user_id = ${userId} and status in ('confirmed', 'waitlisted') and lower(during) > now() for update
      )
      update app.bookings b set status = 'cancelled', cancelled_at = now(), cancel_reason = 'account_deleted'
      from old where b.id = old.id
      returning b.session_id, old.was`;
    await tx`
      update app.users set email = ${`deleted-${userId}@deleted.invalid`}, full_name = 'Изтрит профил', phone = null,
        password_hash = 'deleted', totp_secret_enc = null, totp_enabled_at = null, deleted_at = now(), updated_at = now()
      where id = ${userId}`;
    await tx`delete from app.sessions where user_id = ${userId}`;
    await tx`delete from app.recovery_codes where user_id = ${userId}`;
    await writeAudit(tx, ctx, { action: "user.account.deleted", targetType: "user", targetId: userId });
    // The freed places go to the next people on the waiting lists.
    const { promoteWaitlist } = await import("@/lib/booking/service");
    const sessions = [...new Set((freed as unknown as { session_id: string; was: string }[]).filter((f) => f.was === "confirmed").map((f) => f.session_id))];
    for (const sessionId of sessions) await promoteWaitlist(tx, ctx, sessionId);
  });
  return { ok: true };
}
