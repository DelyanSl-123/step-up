import "server-only";
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { writeAuditSafe, type Ctx } from "@/lib/audit";
import { resolveSession, type SessionLookup, type User } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { sessionCookie } from "@/lib/security/core";

export const SESSION_COOKIE = () => sessionCookie(env().production);
export const PENDING_COOKIE = () => (env().production ? "__Host-pl" : "pl");

/** Client IP: first X-Forwarded-For hop set by the hosting proxy, else X-Real-IP. */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  const xff = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = xff || h.get("x-real-ip") || null;
  return ip && ip.length <= 64 ? ip : null;
}

export const getRequestId = cache(async (): Promise<string> => {
  const h = await headers();
  const id = h.get("x-request-id");
  return id && /^[\w-]{8,64}$/.test(id) ? id : randomUUID();
});

/** The session for this request, resolved once (React cache) and touched at most once a minute. */
export const getSession = cache(async (): Promise<SessionLookup> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE().name)?.value;
  if (!token) return { status: "none" };
  const h = await headers();
  return resolveSession(db(), token, { background: h.get("x-background") === "1", ctx: await baseCtx() });
});

async function baseCtx(): Promise<Ctx> {
  const h = await headers();
  return {
    requestId: await getRequestId(),
    ip: await clientIp(),
    userAgent: h.get("user-agent")?.slice(0, 200) ?? null,
    actorType: "guest",
    actorId: null,
    sessionRef: null,
  };
}

/** Request context for audit records, with the signed-in user if any. */
export async function getCtx(): Promise<Ctx> {
  const base = await baseCtx();
  const s = await getSession();
  if (s.status !== "active") return base;
  return { ...base, actorType: s.user.role === "admin" ? "admin" : "user", actorId: s.user.id, sessionRef: s.sessionRef };
}

export async function currentUser(): Promise<User | null> {
  const s = await getSession();
  return s.status === "active" ? s.user : null;
}

/** Pages and actions call this themselves – layouts alone don't protect data. */
export async function requireUser(nextPath = "/profil"): Promise<{ user: User; session: Extract<SessionLookup, { status: "active" }> }> {
  const s = await getSession();
  if (s.status === "expired") redirect(`/vhod?expired=1&next=${encodeURIComponent(nextPath)}`);
  if (s.status !== "active") redirect(`/vhod?next=${encodeURIComponent(nextPath)}`);
  return { user: s.user, session: s };
}

/** Admin pages need the admin role and 2FA switched on. */
export async function requireAdmin(nextPath = "/admin"): Promise<{ user: User; session: Extract<SessionLookup, { status: "active" }> }> {
  const r = await requireUser(nextPath);
  if (r.user.role !== "admin") {
    await writeAuditSafe(db(), await getCtx(), { action: "security.permission_denied", result: "blocked", reason: "not_admin", data: { path: nextPath } });
    redirect("/profil?denied=1");
  }
  if (!r.user.totp_enabled_at) redirect("/profil/sigurnost?admin2fa=1");
  return r;
}

export async function setSessionCookie(token: string) {
  const c = SESSION_COOKIE();
  (await cookies()).set(c.name, token, c.options);
}

export async function clearSessionCookie() {
  const c = SESSION_COOKIE();
  (await cookies()).set(c.name, "", { ...c.options, maxAge: 0 });
}
