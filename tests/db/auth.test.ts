import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  changePassword,
  confirmTotpEnrollment,
  createSession,
  disableTotp,
  login,
  logout,
  recoveryCodesLeft,
  regenerateRecoveryCodes,
  register,
  requestPasswordReset,
  resetPassword,
  resolveSession,
  startTotpEnrollment,
  verifySecondFactor,
  listSessions,
  endOtherSessions,
  endSessionByRef,
  deleteAccount,
} from "@/lib/auth/service";
import { sha256, totpAt } from "@/lib/security/core";
import { GOOD_PASSWORD, closeSql, ctx, deps, makeUser, resetData, testSql } from "./helpers";

const sql = testSql();
afterAll(closeSql);
beforeEach(() => resetData(sql));

const regInput = (over: Record<string, unknown> = {}) => ({
  email: "Maria.Ivanova@Example.com",
  fullName: "Мария Иванова",
  phone: "+359 888 123 456",
  password: GOOD_PASSWORD,
  acceptTerms: true,
  captchaToken: "pass",
  ...over,
});

async function auditActions(requestId?: string) {
  const rows = requestId
    ? await sql<{ action: string; result: string }[]>`select action, result from app.audit_log where request_id = ${requestId} order by id`
    : await sql<{ action: string; result: string }[]>`select action, result from app.audit_log order by id`;
  return rows.map((r) => `${r.action}:${r.result}`);
}

describe("registration", () => {
  it("creates the user with a hashed password, a session and a welcome email", async () => {
    const r = await register(sql, ctx(), regInput(), deps());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.user.email).toBe("maria.ivanova@example.com");
    expect(r.user.phone).toBe("+359888123456");
    const [u] = await sql`select password_hash from app.users where id = ${r.user.id}`;
    expect(u.password_hash).toMatch(/^scrypt\$/);
    expect(u.password_hash).not.toContain(GOOD_PASSWORD);
    const [s] = await sql`select id_hash from app.sessions where user_id = ${r.user.id}`;
    expect(s.id_hash).toBe(sha256(r.sessionToken));
    const [mail] = await sql`select template from app.email_outbox`;
    expect(mail.template).toBe("welcome");
  });

  it("two users with the same password get different hashes", async () => {
    const a = await register(sql, ctx(), regInput({ email: "a@example.com" }), deps());
    const b = await register(sql, ctx({ ip: "203.0.113.8" }), regInput({ email: "b@example.com" }), deps());
    expect(a.ok && b.ok).toBe(true);
    const rows = await sql`select password_hash from app.users`;
    expect(rows[0].password_hash).not.toBe(rows[1].password_hash);
  });

  it.each([
    ["missing captcha", { captchaToken: undefined }, "captcha"],
    ["failed captcha", { captchaToken: "fail" }, "captcha"],
    ["11 characters", { password: "абвгдежзийк" }, "weak_password"],
    ["common password", { password: "password123" }, "weak_password"],
    ["contains email name", { password: "maria.ivanova-2027!" }, "weak_password"],
    ["contains site name", { password: "Обичам StepUp студиото" }, "weak_password"],
    ["repeated character", { password: "aaaaaaaaaaaa" }, "weak_password"],
    ["terms not accepted", { acceptTerms: false }, "validation"],
    ["invalid email", { email: "not-an-email" }, "validation"],
    ["name with markup", { fullName: "<script>" }, "validation"],
    ["phone with letters", { phone: "0888abc" }, "validation"],
  ])("rejects %s and creates nothing", async (_n, over, error) => {
    const r = await register(sql, ctx(), regInput(over), deps());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(error);
    const [{ n }] = await sql`select count(*)::int as n from app.users`;
    expect(n).toBe(0);
  });

  it("accepts 12 characters, Cyrillic, emoji and spaces (no composition rules)", async () => {
    for (const [i, pw] of ["абвгдежзийкл", "🎵💃🕺🎶🔥✨🌈⭐🎉💜💚🎊", "correct horse battery staple", "  спокойно тук  "].entries()) {
      const r = await register(sql, ctx({ ip: `198.51.100.${i}` }), regInput({ email: `p${i}@example.com`, password: pw }), deps());
      expect(r.ok, pw).toBe(true);
    }
  });

  it("128 characters accepted, 129 rejected", async () => {
    const ok = await register(sql, ctx(), regInput({ email: "x1@example.com", password: "танци и фитнес ".repeat(10).slice(0, 128) }), deps());
    expect(ok.ok).toBe(true);
    const bad = await register(sql, ctx({ ip: "1.1.1.1" }), regInput({ email: "x2@example.com", password: "танци и фитнес ".repeat(10).slice(0, 129) }), deps());
    expect(bad.ok).toBe(false);
  });

  it("rejects a breached password; allows it when the breach service is down and logs that", async () => {
    const breached = await register(sql, ctx(), regInput(), deps({ isBreached: async () => true }));
    expect(breached.ok).toBe(false);
    if (!breached.ok) expect(breached.error).toBe("breached_password");
    const down = await register(sql, ctx(), regInput(), deps({ isBreached: async () => null }));
    expect(down.ok).toBe(true);
    expect(await auditActions()).toContain("auth.password.breach_check_unavailable:failure");
  });

  it("honeypot filled → rejected silently, nothing created", async () => {
    const r = await register(sql, ctx(), regInput({ website: "http://spam" }), deps());
    expect(r.ok).toBe(false);
    expect((await sql`select count(*)::int as n from app.users`)[0].n).toBe(0);
    expect(await auditActions()).toContain("auth.register.honeypot:blocked");
  });

  it("duplicate email → clear message, case-insensitive", async () => {
    await register(sql, ctx(), regInput(), deps());
    const r = await register(sql, ctx({ ip: "9.9.9.9" }), regInput({ email: "MARIA.IVANOVA@example.com" }), deps());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("email_taken");
  });

  it("rate limits registrations per IP (6th in an hour → 429)", async () => {
    const d = deps();
    for (let i = 0; i < 5; i++) await register(sql, ctx(), regInput({ email: `r${i}@example.com` }), d);
    const r = await register(sql, ctx(), regInput({ email: "r6@example.com" }), d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(429);
    d.clock.t += 61 * 60_000;
    expect((await register(sql, ctx(), regInput({ email: "r7@example.com" }), d)).ok).toBe(true);
  });
});

describe("login", () => {
  it("wrong password and unknown email give the same answer", async () => {
    await makeUser(sql, { email: "known@example.com" });
    const a = await login(sql, ctx(), { email: "known@example.com", password: "wrong password here" }, deps());
    const b = await login(sql, ctx(), { email: "nobody@example.com", password: "wrong password here" }, deps());
    expect(a.ok || b.ok).toBe(false);
    if (!a.ok && !b.ok) {
      expect(a.message).toBe(b.message);
      expect(a.status).toBe(b.status);
    }
  });

  it("logs every step with the same request id and creates a session", async () => {
    const u = await makeUser(sql);
    const c = ctx();
    const r = await login(sql, c, { email: u.email, password: GOOD_PASSWORD }, deps());
    expect(r.ok && r.kind === "session").toBe(true);
    expect(await auditActions(c.requestId)).toEqual([
      "auth.login.attempt:success",
      "auth.login.password_ok:success",
      "auth.session.created:success",
    ]);
  });

  it("asks for CAPTCHA only after 3 failures", async () => {
    const u = await makeUser(sql);
    const d = deps();
    for (let i = 0; i < 3; i++) {
      const r = await login(sql, ctx({ ip: `10.0.0.${i}` }), { email: u.email, password: "nope nope nope" }, d);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.captchaRequired).toBe(i >= 2);
    }
    const noCaptcha = await login(sql, ctx({ ip: "10.0.1.1" }), { email: u.email, password: GOOD_PASSWORD }, d);
    expect(noCaptcha.ok).toBe(false);
    if (!noCaptcha.ok) expect(noCaptcha.error).toBe("captcha");
    const withCaptcha = await login(sql, ctx({ ip: "10.0.1.1" }), { email: u.email, password: GOOD_PASSWORD, captchaToken: "pass" }, d);
    expect(withCaptcha.ok).toBe(true);
  });

  it("11th attempt from one IP in 15 minutes → 429, allowed again after the window", async () => {
    const u = await makeUser(sql);
    const d = deps();
    for (let i = 0; i < 10; i++) await login(sql, ctx(), { email: `x${i}@example.com`, password: "whatever here", captchaToken: "pass" }, d);
    const r = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD, captchaToken: "pass" }, d);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(429);
      expect(r.message).toMatch(/Опитайте отново след/);
    }
    d.clock.t += 16 * 60_000;
    expect((await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD, captchaToken: "pass" }, d)).ok).toBe(true);
  });

  it("NFKC: a full-width password logs in like its normal form", async () => {
    const u = await makeUser(sql, { password: "ＡＢＣ dance studio 42" });
    const r = await login(sql, ctx(), { email: u.email, password: "ABC dance studio 42" }, deps());
    expect(r.ok).toBe(true);
  });

  it("upgrades an old-parameter hash after a successful login", async () => {
    const u = await makeUser(sql);
    // A genuinely weaker hash (N=2^14, p=1), as an older version might have stored.
    const { scryptSync, randomBytes } = await import("node:crypto");
    const salt = randomBytes(16);
    const key = scryptSync(GOOD_PASSWORD.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1 });
    const old = ["scrypt", 16384, 8, 1, salt.toString("base64url"), key.toString("base64url")].join("$");
    await sql`update app.users set password_hash = ${old} where id = ${u.id}`;
    expect((await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, deps())).ok).toBe(true);
    const [row] = await sql`select password_hash from app.users where id = ${u.id}`;
    expect(row.password_hash).toMatch(/^scrypt\$32768\$8\$3\$/);
  });
});

describe("sessions", () => {
  it("29:59 idle → active; 30:00 → expired, row deleted, logged", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const token = await createSession(sql, ctx(), u.id, d);
    d.clock.t += 29 * 60_000 + 59_000;
    expect((await resolveSession(sql, token, { background: true }, d)).status).toBe("active");
    d.clock.t += 1000;
    const r = await resolveSession(sql, token, { ctx: ctx() }, d);
    expect(r).toEqual({ status: "expired", reason: "idle" });
    expect((await sql`select count(*)::int as n from app.sessions`)[0].n).toBe(0);
    expect(await auditActions()).toContain("auth.session.expired:success");
    expect((await resolveSession(sql, token, {}, d)).status).toBe("none");
  });

  it("activity at minute 20 moves the limit to minute 50", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const token = await createSession(sql, ctx(), u.id, d);
    d.clock.t += 20 * 60_000;
    await resolveSession(sql, token, {}, d);
    d.clock.t += 29 * 60_000;
    expect((await resolveSession(sql, token, { background: true }, d)).status).toBe("active");
    d.clock.t += 60_000;
    expect((await resolveSession(sql, token, { background: true }, d)).status).toBe("expired");
  });

  it("background polling does not extend the session", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const token = await createSession(sql, ctx(), u.id, d);
    for (let m = 0; m < 25; m += 5) {
      d.clock.t += 5 * 60_000;
      await resolveSession(sql, token, { background: true }, d);
    }
    d.clock.t += 5 * 60_000;
    expect((await resolveSession(sql, token, { background: true }, d)).status).toBe("expired");
  });

  it("ends 8 hours after sign-in even with constant activity", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const token = await createSession(sql, ctx(), u.id, d);
    for (let i = 0; i < 8 * 3 - 1; i++) {
      d.clock.t += 20 * 60_000;
      expect((await resolveSession(sql, token, {}, d)).status).toBe("active");
    }
    d.clock.t += 20 * 60_000;
    expect(await resolveSession(sql, token, {}, d)).toEqual({ status: "expired", reason: "absolute" });
  });

  it("stores only the hash; sign-out deletes the row", async () => {
    const u = await makeUser(sql);
    const token = await createSession(sql, ctx(), u.id, deps());
    const rows = await sql`select id_hash from app.sessions`;
    expect(rows[0].id_hash).toBe(sha256(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    await logout(sql, ctx(), token);
    expect((await resolveSession(sql, token, {}, deps())).status).toBe("none");
  });

  it("lists sessions; ends one by reference; 'everywhere else' keeps the current one", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const a = await createSession(sql, ctx({ userAgent: "Phone" }), u.id, d);
    const b = await createSession(sql, ctx({ userAgent: "Laptop" }), u.id, d);
    const c = await createSession(sql, ctx({ userAgent: "Tablet" }), u.id, d);
    const list = await listSessions(sql, u.id, sha256(a));
    expect(list).toHaveLength(3);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(await endSessionByRef(sql, ctx(), u.id, sha256(b).slice(0, 12))).toBe(true);
    expect((await resolveSession(sql, b, {}, d)).status).toBe("none");
    await endOtherSessions(sql, ctx(), u.id, sha256(a));
    expect((await resolveSession(sql, c, {}, d)).status).toBe("none");
    expect((await resolveSession(sql, a, {}, d)).status).toBe("active");
  });

  it("a different user's session reference can't be ended", async () => {
    const u1 = await makeUser(sql);
    const u2 = await makeUser(sql);
    const t2 = await createSession(sql, ctx(), u2.id, deps());
    expect(await endSessionByRef(sql, ctx(), u1.id, sha256(t2).slice(0, 12))).toBe(false);
    expect((await resolveSession(sql, t2, {}, deps())).status).toBe("active");
  });
});

describe("password change and reset", () => {
  it("change: wrong current rejected; success ends other sessions and issues a new id", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const current = await createSession(sql, ctx(), u.id, d);
    const other = await createSession(sql, ctx(), u.id, d);
    const bad = await changePassword(sql, ctx(), u.id, sha256(current), { current: "wrong wrong wrong", next: "нова дълга парола 2027" }, d);
    expect(bad.ok).toBe(false);
    const ok = await changePassword(sql, ctx(), u.id, sha256(current), { current: GOOD_PASSWORD, next: "нова дълга парола 2027" }, d);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.sessionToken).not.toBe(current);
    expect((await resolveSession(sql, other, {}, d)).status).toBe("none");
    expect((await resolveSession(sql, ok.sessionToken, {}, d)).status).toBe("active");
  });

  it("reset: same answer for unknown email; token single use; stored as hash; ends sessions", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const session = await createSession(sql, ctx(), u.id, d);
    const unknown = await requestPasswordReset(sql, ctx(), { email: "nobody@example.com", captchaToken: "pass" }, d);
    const known = await requestPasswordReset(sql, ctx(), { email: u.email, captchaToken: "pass" }, d);
    expect(unknown).toEqual(known);
    const [mail] = await sql<{ payload: { url: string } }[]>`select payload from app.email_outbox where template = 'password_reset'`;
    const token = new URL(mail.payload.url).searchParams.get("token")!;
    const [row] = await sql`select token_hash from app.password_resets`;
    expect(row.token_hash).toBe(sha256(token));
    expect((await resetPassword(sql, ctx(), { token, password: "short" }, d)).ok).toBe(false);
    expect((await resetPassword(sql, ctx(), { token, password: "совсем нова парола 9" }, d)).ok).toBe(true);
    expect((await resetPassword(sql, ctx(), { token, password: "още една нова парола" }, d)).ok).toBe(false);
    expect((await resolveSession(sql, session, {}, d)).status).toBe("none");
    expect((await login(sql, ctx(), { email: u.email, password: "совсем нова парола 9" }, d)).ok).toBe(true);
  });

  it("reset: a newer request invalidates the older link; expired link rejected", async () => {
    const u = await makeUser(sql);
    const d = deps();
    await requestPasswordReset(sql, ctx(), { email: u.email, captchaToken: "pass" }, d);
    await requestPasswordReset(sql, ctx(), { email: u.email, captchaToken: "pass" }, d);
    const mails = await sql<{ payload: { url: string } }[]>`select payload from app.email_outbox where template = 'password_reset' order by id`;
    const [first, second] = mails.map((m) => new URL(m.payload.url).searchParams.get("token")!);
    expect((await resetPassword(sql, ctx(), { token: first, password: "совсем нова парола 9" }, d)).ok).toBe(false);
    d.clock.t += 46 * 60_000;
    expect((await resetPassword(sql, ctx(), { token: second, password: "совсем нова парола 9" }, d)).ok).toBe(false);
  });

  it("reset request requires CAPTCHA", async () => {
    const r = await requestPasswordReset(sql, ctx(), { email: "a@example.com" }, deps());
    expect(r.ok).toBe(false);
  });
});

describe("two-factor authentication", () => {
  async function enrolled() {
    const u = await makeUser(sql);
    const d = deps();
    const start = await startTotpEnrollment(sql, ctx(), u.id, d);
    if (!start.ok) throw new Error("enroll failed");
    const done = await confirmTotpEnrollment(sql, ctx(), u.id, totpAt(start.secret, d.clock.t), d);
    if (!done.ok) throw new Error("confirm failed");
    d.clock.t += 60_000; // move past the enrollment step
    return { u, d, secret: start.secret, codes: done.recoveryCodes };
  }

  it("is not active until confirmed; wrong code doesn't enable; secret stored encrypted", async () => {
    const u = await makeUser(sql);
    const d = deps();
    const start = await startTotpEnrollment(sql, ctx(), u.id, d);
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    expect(start.uri).toMatch(/^otpauth:\/\/totp\/Step%20Up%20with%20Plamy:/);
    const [row] = await sql`select totp_secret_enc, totp_enabled_at from app.users where id = ${u.id}`;
    expect(row.totp_enabled_at).toBeNull();
    expect(row.totp_secret_enc).not.toContain(start.secret);
    expect(row.totp_secret_enc).toMatch(/^v1\./);
    expect((await confirmTotpEnrollment(sql, ctx(), u.id, "000000", d)).ok).toBe(false);
    const r = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    expect(r.ok && r.kind).toBe("session");
  });

  it("password alone gives no session; code completes the login with a new session", async () => {
    const { u, d, secret } = await enrolled();
    const r = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD, next: "/profil" }, d);
    expect(r.ok && r.kind).toBe("pending_2fa");
    if (!r.ok || r.kind !== "pending_2fa") return;
    expect((await resolveSession(sql, r.pendingToken, {}, d)).status).toBe("none");
    const v = await verifySecondFactor(sql, ctx(), r.pendingToken, totpAt(secret, d.clock.t), d);
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.next).toBe("/profil");
      expect(v.sessionToken).not.toBe(r.pendingToken);
    }
  });

  it("accepts ±1 step drift and spaces; rejects ±2 steps, letters, 5 and 7 digits", async () => {
    const { u, d, secret } = await enrolled();
    const pending = async () => {
      const r = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
      if (!r.ok || r.kind !== "pending_2fa") throw new Error("no pending");
      return r.pendingToken;
    };
    for (const bad of [totpAt(secret, d.clock.t + 60_000), totpAt(secret, d.clock.t - 60_000), "12345a", "12345", "1234567"]) {
      expect((await verifySecondFactor(sql, ctx(), await pending(), bad, d)).ok, bad).toBe(false);
    }
    const c = totpAt(secret, d.clock.t + 30_000);
    expect((await verifySecondFactor(sql, ctx(), await pending(), `${c.slice(0, 3)} ${c.slice(3)}`, d)).ok).toBe(true);
    d.clock.t += 90_000;
    expect((await verifySecondFactor(sql, ctx(), await pending(), totpAt(secret, d.clock.t - 30_000), d)).ok).toBe(true);
  });

  it("the same code can't be used twice (replay)", async () => {
    const { u, d, secret } = await enrolled();
    const code = totpAt(secret, d.clock.t);
    const p1 = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    const p2 = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    if (!p1.ok || p1.kind !== "pending_2fa" || !p2.ok || p2.kind !== "pending_2fa") throw new Error();
    expect((await verifySecondFactor(sql, ctx(), p1.pendingToken, code, d)).ok).toBe(true);
    expect((await verifySecondFactor(sql, ctx(), p2.pendingToken, code, d)).ok).toBe(false);
  });

  it("pending login expires after 5 minutes; 5 wrong codes end it", async () => {
    const { u, d, secret } = await enrolled();
    const p = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    if (!p.ok || p.kind !== "pending_2fa") throw new Error();
    d.clock.t += 5 * 60_000 + 1000;
    const late = await verifySecondFactor(sql, ctx(), p.pendingToken, totpAt(secret, d.clock.t), d);
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.error).toBe("pending_expired");

    const q = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    if (!q.ok || q.kind !== "pending_2fa") throw new Error();
    for (let i = 0; i < 4; i++) {
      const r = await verifySecondFactor(sql, ctx(), q.pendingToken, "000000", d);
      if (!r.ok) expect(r.error).toBe("wrong_code");
    }
    const fifth = await verifySecondFactor(sql, ctx(), q.pendingToken, "000000", d);
    if (!fifth.ok) expect(fifth.error).toBe("too_many_codes");
    const after = await verifySecondFactor(sql, ctx(), q.pendingToken, totpAt(secret, d.clock.t), d);
    if (!after.ok) expect(after.error).toBe("pending_expired");
  });

  it("recovery code works once, any case, with or without dash", async () => {
    const { u, d, codes } = await enrolled();
    expect(codes).toHaveLength(10);
    const use = async (code: string) => {
      const p = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
      if (!p.ok || p.kind !== "pending_2fa") throw new Error();
      return verifySecondFactor(sql, ctx(), p.pendingToken, code, d);
    };
    expect((await use(codes[0].toLowerCase())).ok).toBe(true);
    expect((await use(codes[0])).ok).toBe(false);
    expect((await use(codes[1].replace("-", ""))).ok).toBe(true);
    expect(await recoveryCodesLeft(sql, u.id)).toBe(8);
    expect(await auditActions()).toContain("auth.recovery_code.used:success");
  });

  it("disable needs both password and a current code; regenerate invalidates old codes", async () => {
    const { u, d, secret, codes } = await enrolled();
    expect((await disableTotp(sql, ctx(), u.id, { password: "wrong password!", code: totpAt(secret, d.clock.t) }, d)).ok).toBe(false);
    expect((await disableTotp(sql, ctx(), u.id, { password: GOOD_PASSWORD, code: "000000" }, d)).ok).toBe(false);
    const regen = await regenerateRecoveryCodes(sql, ctx(), u.id, { password: GOOD_PASSWORD, code: totpAt(secret, d.clock.t) }, d);
    expect(regen.ok).toBe(true);
    const p = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    if (!p.ok || p.kind !== "pending_2fa") throw new Error();
    expect((await verifySecondFactor(sql, ctx(), p.pendingToken, codes[2], d)).ok).toBe(false);
    d.clock.t += 60_000;
    expect((await disableTotp(sql, ctx(), u.id, { password: GOOD_PASSWORD, code: totpAt(secret, d.clock.t) }, d)).ok).toBe(true);
    const r = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    expect(r.ok && r.kind).toBe("session");
  });

  it("password reset keeps 2FA on", async () => {
    const { u, d } = await enrolled();
    await requestPasswordReset(sql, ctx(), { email: u.email, captchaToken: "pass" }, d);
    const [mail] = await sql<{ payload: { url: string } }[]>`select payload from app.email_outbox where template = 'password_reset'`;
    await resetPassword(sql, ctx(), { token: new URL(mail.payload.url).searchParams.get("token")!, password: "совсем нова парола 9" }, d);
    const r = await login(sql, ctx(), { email: u.email, password: "совсем нова парола 9" }, d);
    expect(r.ok && r.kind).toBe("pending_2fa");
  });

  it("wrong TOTP_ENCRYPTION_KEY → clear error, never a bypass", async () => {
    const { u, d } = await enrolled();
    const p = await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, d);
    if (!p.ok || p.kind !== "pending_2fa") throw new Error();
    const wrongKey = { ...d, totpKey: () => Buffer.alloc(32, 1).toString("base64") };
    await expect(verifySecondFactor(sql, ctx(), p.pendingToken, "123456", wrongKey)).rejects.toThrow(/TOTP_ENCRYPTION_KEY/);
    expect((await sql`select count(*)::int as n from app.sessions where user_id = ${u.id}`)[0].n).toBe(0);
  });

  it("admins can't switch 2FA off", async () => {
    const admin = await makeUser(sql, { role: "admin" });
    const d = deps();
    const s = await startTotpEnrollment(sql, ctx(), admin.id, d);
    if (!s.ok) throw new Error();
    await confirmTotpEnrollment(sql, ctx(), admin.id, totpAt(s.secret, d.clock.t), d);
    d.clock.t += 60_000;
    const r = await disableTotp(sql, ctx(), admin.id, { password: GOOD_PASSWORD, code: totpAt(s.secret, d.clock.t) }, d);
    expect(r.ok).toBe(false);
  });
});

describe("account deletion", () => {
  it("anonymizes the user, ends sessions and blocks login", async () => {
    const u = await makeUser(sql);
    const token = await createSession(sql, ctx(), u.id, deps());
    expect((await deleteAccount(sql, ctx(), u.id, "wrong")).ok).toBe(false);
    expect((await deleteAccount(sql, ctx(), u.id, GOOD_PASSWORD)).ok).toBe(true);
    const [row] = await sql`select email, full_name, phone from app.users where id = ${u.id}`;
    expect(row.email).toMatch(/@deleted\.invalid$/);
    expect((await resolveSession(sql, token, {}, deps())).status).toBe("none");
    expect((await login(sql, ctx(), { email: u.email, password: GOOD_PASSWORD }, deps())).ok).toBe(false);
  });
});
