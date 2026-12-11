/**
 * Dependency-free security helpers for Node 18+ (TypeScript).
 * Copied from the web-auth-security skill helpers; keep in sync when updating.
 *
 *  - Password policy check (NIST SP 800-63B style) + breached-password check (HIBP k-anonymity)
 *  - Password hashing with scrypt (node:crypto), self-describing hash string, rehash detection
 *  - Cloudflare Turnstile server-side verification
 *  - TOTP (RFC 6238) secret generation, otpauth URI, verification with replay protection
 *  - AES-256-GCM encryption for TOTP secrets at rest
 *  - Recovery codes and one-time tokens (stored as SHA-256 hashes)
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";

/* ------------------------------------------------------------------ */
/* AI bot blocking                                                    */
/* ------------------------------------------------------------------ */

/**
 * Known AI crawlers and AI assistant fetchers (robots.txt tokens; also matched in User-Agent).
 * Groups let a site keep, say, AI search visibility while blocking training.
 * Lists change often: re-check vendor docs when touching this.
 */
export const AI_BOTS = {
  /** Collect pages to train models. */
  training: [
    "GPTBot", "ClaudeBot", "anthropic-ai", "Google-Extended", "Applebot-Extended",
    "meta-externalagent", "CCBot", "Bytespider", "Amazonbot", "cohere-ai",
    "cohere-training-data-crawler", "MistralAI-Training", "AI2Bot", "Diffbot",
  ],
  /** Index pages for AI search answers. */
  search: [
    "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "meta-webindexer",
    "MistralAI-Index", "Amzn-SearchBot", "DuckAssistBot", "YouBot",
  ],
  /** Fetch a page live when a chatbot user asks about it (often ignore robots.txt). */
  userFetch: [
    "ChatGPT-User", "Claude-User", "Claude-Web", "Perplexity-User",
    "meta-externalfetcher", "MistralAI-User",
  ],
} as const;

export type AiBotGroup = keyof typeof AI_BOTS;
export const ALL_AI_GROUPS: AiBotGroup[] = ["training", "search", "userFetch"];

/**
 * Tokens that appear only in robots.txt and never in a User-Agent header
 * (Google and Apple fetch with their normal crawlers and read these as opt-outs).
 */
const ROBOTS_ONLY = new Set(["Google-Extended", "Applebot-Extended"]);

export function aiBotTokens(groups: AiBotGroup[] = ALL_AI_GROUPS): string[] {
  return groups.flatMap((g) => [...AI_BOTS[g]]);
}

/** robots.txt block for AI bots; append to (not replace) the site's existing rules. */
export function aiRobotsTxt(groups: AiBotGroup[] = ALL_AI_GROUPS): string {
  return aiBotTokens(groups).map((t) => `User-agent: ${t}\nDisallow: /\n`).join("\n");
}

/** Returns the matched bot token, or null. Case-insensitive, whole-token match. */
export function matchAiBot(userAgent: string | undefined, groups: AiBotGroup[] = ALL_AI_GROUPS): string | null {
  if (!userAgent) return null;
  const ua = userAgent.toLowerCase();
  for (const token of aiBotTokens(groups)) {
    if (ROBOTS_ONLY.has(token)) continue;
    const t = token.toLowerCase();
    const i = ua.indexOf(t);
    if (i < 0) continue;
    const before = i === 0 ? "" : ua[i - 1];
    const after = ua[i + t.length] ?? "";
    if (!/[a-z0-9-]/.test(before) && !/[a-z0-9-]/.test(after)) return token;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Password policy                                                    */
/* ------------------------------------------------------------------ */

// Policy rules live in a browser-safe module (no node:crypto) so the sign-up form can
// give instant feedback with exactly the same rules as the server.
import { normalizePassword } from "./policy";
export {
  PASSWORD_MIN,
  PASSWORD_MAX,
  checkPasswordPolicy,
  normalizePassword,
  type PasswordProblem,
} from "./policy";

/**
 * true = found in breaches, false = not found, null = could not check (fail open: allow,
 * but log). Only the first 5 hex chars of the SHA-1 leave the server.
 */
export async function isBreachedPassword(rawPassword: string, appName = "web-app"): Promise<boolean | null> {
  const sha1 = createHash("sha1").update(normalizePassword(rawPassword), "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": appName },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = await res.text();
    return body.split("\n").some((line) => {
      const [hashSuffix, count] = line.trim().split(":");
      return hashSuffix === suffix && Number(count) > 0; // padding rows have count 0
    });
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Password hashing (scrypt)                                          */
/* ------------------------------------------------------------------ */

// OWASP-listed scrypt setting that fits small hosts: N=2^15, r=8, p=3 (~32 MiB per hash).
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, keylen: 32 };

function scrypt(pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(pw, salt, keylen, { ...opts, maxmem: 128 * opts.N * opts.r * 2 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

/** Returns "scrypt$N$r$p$salt$hash" (base64url parts). */
export async function hashPassword(rawPassword: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(normalizePassword(rawPassword), salt, SCRYPT.keylen, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(
  rawPassword: string,
  stored: string,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return { ok: false, needsRehash: false };
  const [, n, r, p, saltB64, hashB64] = parts;
  const opts = { N: Number(n), r: Number(r), p: Number(p) };
  const expected = Buffer.from(hashB64, "base64url");
  const actual = await scrypt(normalizePassword(rawPassword), Buffer.from(saltB64, "base64url"), expected.length, opts);
  const ok = actual.length === expected.length && timingSafeEqual(actual, expected);
  const needsRehash = ok && (opts.N !== SCRYPT.N || opts.r !== SCRYPT.r || opts.p !== SCRYPT.p);
  return { ok, needsRehash };
}

/** Hash this once at startup and verify against it when the user does not exist (equal timing). */
export const DUMMY_HASH_PROMISE = hashPassword(randomBytes(16).toString("hex"));

/* ------------------------------------------------------------------ */
/* Cloudflare Turnstile                                               */
/* ------------------------------------------------------------------ */

/** Cloudflare's documented test keys, for tests and local dev only. */
export const TURNSTILE_TEST = {
  siteKeyPass: "1x00000000000000000000AA",
  siteKeyFail: "2x00000000000000000000AB",
  siteKeyInteractive: "3x00000000000000000000FF",
  secretPass: "1x0000000000000000000000000000000AA",
  secretFail: "2x0000000000000000000000000000000AA",
  secretSpent: "3x0000000000000000000000000000000AA",
};

export interface TurnstileResult {
  ok: boolean;
  errors: string[];
}

/**
 * Server-side check. Fails closed: no token, network error or timeout = not human.
 * Pass expectedAction to stop a token from one form being reused on another.
 */
export async function verifyTurnstile(
  token: unknown,
  opts: { secret: string; remoteIp?: string; expectedAction?: string; expectedHostname?: string },
): Promise<TurnstileResult> {
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { ok: false, errors: ["missing-input-response"] };
  }
  const form = new URLSearchParams({ secret: opts.secret, response: token });
  if (opts.remoteIp) form.set("remoteip", opts.remoteIp);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as {
      success: boolean;
      "error-codes"?: string[];
      action?: string;
      hostname?: string;
    };
    const errors = data["error-codes"] ?? [];
    if (!data.success) return { ok: false, errors };
    if (opts.expectedAction && data.action && data.action !== opts.expectedAction) {
      return { ok: false, errors: ["action-mismatch"] };
    }
    if (opts.expectedHostname && data.hostname && data.hostname !== opts.expectedHostname) {
      return { ok: false, errors: ["hostname-mismatch"] };
    }
    return { ok: true, errors };
  } catch {
    return { ok: false, errors: ["verify-unreachable"] };
  }
}

/* ------------------------------------------------------------------ */
/* TOTP (RFC 6238, SHA-1, 6 digits, 30 s) - what authenticator apps use */
/* ------------------------------------------------------------------ */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("Invalid base32");
    value = ((value << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20)); // 160 bits, as RFC 4226 recommends
}

export function totpUri(secret: string, issuer: string, account: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const q = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${q.toString()}`;
}

function hotp(key: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return (bin % 10 ** digits).toString().padStart(digits, "0");
}

export function totpAt(secret: string, timeMs: number, digits = 6): string {
  return hotp(base32Decode(secret), Math.floor(timeMs / 1000 / 30), digits);
}

/**
 * Returns the matched time step (store it as last_totp_step) or null.
 * Accepts one step of clock drift either side and rejects any step <= lastUsedStep (replay).
 */
export function verifyTotp(
  secret: string,
  code: string,
  lastUsedStep: number | null,
  nowMs = Date.now(),
): number | null {
  const cleaned = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(cleaned)) return null;
  const key = base32Decode(secret);
  const step = Math.floor(nowMs / 1000 / 30);
  for (const s of [step - 1, step, step + 1]) {
    if (lastUsedStep !== null && s <= lastUsedStep) continue;
    if (timingSafeEqual(Buffer.from(hotp(key, s)), Buffer.from(cleaned))) return s;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Encryption at rest for TOTP secrets (AES-256-GCM)                  */
/* ------------------------------------------------------------------ */

/** keyB64 = 32 random bytes, base64 (e.g. env TOTP_ENCRYPTION_KEY = `openssl rand -base64 32`). */
function loadKey(keyB64: string): Buffer {
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes (base64)");
  return key;
}

export function encryptSecret(plain: string, keyB64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", loadKey(keyB64), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(stored: string, keyB64: string): string {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", loadKey(keyB64), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/* ------------------------------------------------------------------ */
/* Recovery codes and one-time tokens                                 */
/* ------------------------------------------------------------------ */

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Show `codes` to the user once; store only `hashes` (each single-use). */
export function generateRecoveryCodes(count = 10): { codes: string[]; hashes: string[] } {
  const codes = Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10); // ~50 bits each
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  return { codes, hashes: codes.map((c) => sha256(normalizeRecoveryCode(c))) };
}

export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z2-7]/g, "");
}

/** For password-reset links, email-change links, "pending 2FA" session ids. Store sha256(token). */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
}

/* ------------------------------------------------------------------ */
/* Sessions (server-side, 30-minute idle timeout)                     */
/* ------------------------------------------------------------------ */

export const SESSION = {
  idleMs: 30 * 60 * 1000, // signed out after 30 minutes without activity
  absoluteMs: 8 * 60 * 60 * 1000, // and in any case 8 hours after sign-in
  touchEveryMs: 60 * 1000, // write last_seen at most once a minute
  warnBeforeMs: 2 * 60 * 1000, // browser warning before idle sign-out
};

export interface SessionRow {
  idHash: string; // sha256 of the cookie value; the raw id is never stored
  userId: string;
  createdAt: number;
  lastSeenAt: number;
}

export type SessionState = "active" | "idle_expired" | "absolute_expired";

export function sessionState(s: SessionRow, now = Date.now(), cfg = SESSION): SessionState {
  if (now - s.createdAt >= cfg.absoluteMs) return "absolute_expired";
  if (now - s.lastSeenAt >= cfg.idleMs) return "idle_expired";
  return "active";
}

/** When it is worth writing a new last_seen (keeps DB writes low). */
export function shouldTouch(s: SessionRow, now = Date.now(), cfg = SESSION): boolean {
  return now - s.lastSeenAt >= cfg.touchEveryMs;
}

/** Milliseconds until the session ends, for the browser's countdown/warning. */
export function sessionRemainingMs(s: SessionRow, now = Date.now(), cfg = SESSION): number {
  return Math.max(0, Math.min(s.lastSeenAt + cfg.idleMs, s.createdAt + cfg.absoluteMs) - now);
}

/**
 * Cookie settings. "__Host-" requires Secure, Path=/ and no Domain, which pins the cookie
 * to this exact host. Locally over http use a plain name ("sid") with secure=false.
 * No maxAge: the server decides expiry, and the cookie dies with the browser.
 */
export function sessionCookie(production: boolean) {
  return {
    name: production ? "__Host-sid" : "sid",
    options: { httpOnly: true, secure: production, sameSite: "lax" as const, path: "/" },
  };
}

/* ------------------------------------------------------------------ */
/* Audit log (one record per step, with the data that was recorded)   */
/* ------------------------------------------------------------------ */

/** Field names whose values must never reach a log (matched case-insensitively, by substring). */
const SECRET_FIELDS = [
  "password", "passwd", "secret", "token", "otp", "totp", "code", "captcha",
  "recovery", "cookie", "authorization", "apikey", "api_key", "card", "cvv", "iban",
];
/** Personal data: logged masked, so the log proves what changed without copying it in full. */
const PERSONAL_FIELDS = ["email", "phone", "address", "full_name", "birth"];
/** Short personal keys matched exactly, so e.g. "description" isn't mistaken for "ip". */
const PERSONAL_EXACT = ["ip", "message"];

export function maskValue(value: unknown): string {
  const s = String(value ?? "");
  if (s.includes("@")) {
    const [user, domain] = s.split("@");
    return `${user.slice(0, 1)}***@${domain}`;
  }
  if (s.length <= 4) return "***";
  return `***${s.slice(-4)}`;
}

export type AuditValue = string | number | boolean | null;

/** Turns any object (request body, before/after rows) into log-safe data. */
export function redactForLog(data: Record<string, unknown>): Record<string, AuditValue> {
  const out: Record<string, AuditValue> = {};
  for (const [key, value] of Object.entries(data)) {
    const k = key.toLowerCase();
    if (SECRET_FIELDS.some((f) => k.includes(f))) out[key] = "[redacted]";
    else if (PERSONAL_FIELDS.some((f) => k.includes(f)) || PERSONAL_EXACT.includes(k)) out[key] = value == null ? null : maskValue(value);
    else if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      out[key] = typeof value === "string" && value.length > 500 ? `${value.slice(0, 500)}…` : (value as AuditValue);
    } else out[key] = "[object]";
  }
  return out;
}

/** Field-by-field difference between two versions of a record, already redacted. */
export function auditDiff(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): Record<string, { from: AuditValue; to: AuditValue }> {
  const b = redactForLog(before ?? {});
  const a = redactForLog(after ?? {});
  const rawB = before ?? {};
  const rawA = after ?? {};
  const changes: Record<string, { from: AuditValue; to: AuditValue }> = {};
  for (const key of new Set([...Object.keys(rawB), ...Object.keys(rawA)])) {
    if (JSON.stringify(rawB[key]) === JSON.stringify(rawA[key])) continue; // compare raw values
    changes[key] = { from: b[key] ?? null, to: a[key] ?? null };
  }
  return changes;
}

export interface AuditEntry {
  at: string; // ISO time
  requestId: string; // ties all steps of one request together
  actorType: "user" | "admin" | "system" | "guest" | "bot";
  actorId: string | null;
  sessionRef: string | null; // first 12 chars of the session id hash, never the id
  ip: string | null;
  userAgent: string | null; // shortened
  action: string; // e.g. "auth.login.password_ok", "product.update"
  targetType: string | null;
  targetId: string | null;
  result: "success" | "failure" | "blocked";
  reason: string | null; // e.g. "wrong_password", "captcha_failed"
  data: Record<string, unknown>; // redacted data or a diff from auditDiff
}

/**
 * Hash chain: each row stores sha256(previous hash + this row). Editing or deleting a past
 * row breaks every hash after it, so tampering becomes visible. Store `hash` with the row.
 */
export function chainHash(prevHash: string, entry: AuditEntry): string {
  return sha256(prevHash + JSON.stringify(entry));
}

/** Returns the index of the first broken row, or -1 when the chain is intact. */
export function verifyChain(rows: { entry: AuditEntry; hash: string }[], genesis = "genesis"): number {
  let prev = genesis;
  for (let i = 0; i < rows.length; i++) {
    if (chainHash(prev, rows[i].entry) !== rows[i].hash) return i;
    prev = rows[i].hash;
  }
  return -1;
}
