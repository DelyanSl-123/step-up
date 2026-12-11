"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { flushEmailsLater } from "@/lib/after-response";
import {
  defaultDeps,
  login,
  logout,
  register,
  requestPasswordReset,
  resetPassword,
  safeNextPath,
  verifySecondFactor,
} from "@/lib/auth/service";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { clearSessionCookie, getCtx, PENDING_COOKIE, SESSION_COOKIE, setSessionCookie } from "@/lib/request";
import { formObject, keepValues, type FormState } from "./types";

function str(form: FormData, k: string): string {
  const v = form.get(k);
  return typeof v === "string" ? v : "";
}

export async function registerAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const input = { ...formObject(form), acceptTerms: form.get("acceptTerms") === "on" };
  const r = await register(db(), await getCtx(), input);
  if (!r.ok) return { ok: false, message: r.message, field: r.field, values: keepValues(form, ["email", "fullName", "phone"]), at: Date.now() };
  await setSessionCookie(r.sessionToken);
  flushEmailsLater();
  redirect(safeNextPath(str(form, "next")) ?? "/profil?welcome=1");
}

export async function loginAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const next = safeNextPath(str(form, "next"));
  const r = await login(db(), await getCtx(), { email: form.get("email"), password: form.get("password"), captchaToken: form.get("captchaToken"), next });
  if (!r.ok) return { ok: false, message: r.message, field: r.field, captchaRequired: r.captchaRequired, values: keepValues(form, ["email"]), at: Date.now() };
  if (r.kind === "pending_2fa") {
    (await cookies()).set(PENDING_COOKIE(), r.pendingToken, { httpOnly: true, secure: env().production, sameSite: "lax", path: "/", maxAge: 5 * 60 });
    redirect("/vhod/kod");
  }
  await setSessionCookie(r.sessionToken);
  redirect(next ?? (r.user.role === "admin" ? "/admin" : "/profil"));
}

export async function verify2faAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const jar = await cookies();
  const pending = jar.get(PENDING_COOKIE())?.value;
  const r = await verifySecondFactor(db(), await getCtx(), pending, form.get("code"));
  if (!r.ok) {
    if (r.error === "pending_expired" || r.error === "too_many_codes") {
      jar.delete(PENDING_COOKIE());
      redirect(`/vhod?msg=${r.error === "too_many_codes" ? "codes" : "pending"}`);
    }
    return { ok: false, message: r.message, field: r.field, at: Date.now() };
  }
  jar.delete(PENDING_COOKIE());
  await setSessionCookie(r.sessionToken);
  redirect(r.next ?? (r.user.role === "admin" ? "/admin" : "/profil"));
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  await logout(db(), await getCtx(), jar.get(SESSION_COOKIE().name)?.value);
  await clearSessionCookie();
  redirect("/vhod?msg=logout");
}

export async function forgotAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const r = await requestPasswordReset(db(), await getCtx(), formObject(form));
  if (!r.ok) return { ok: false, message: r.message, field: r.field, values: keepValues(form, ["email"]), at: Date.now() };
  flushEmailsLater();
  return { ok: true, message: "Ако има профил с този имейл, изпратихме линк за нова парола. Проверете пощата си (и папка „Спам“). Линкът важи 45 минути.", at: Date.now() };
}

export async function resetAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const r = await resetPassword(db(), await getCtx(), { token: form.get("token"), password: form.get("password") }, defaultDeps());
  if (!r.ok) return { ok: false, message: r.message, field: r.field, at: Date.now() };
  flushEmailsLater();
  redirect("/vhod?msg=reset");
}
