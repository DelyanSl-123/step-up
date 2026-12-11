"use server";
import QRCode from "qrcode";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { flushEmailsLater } from "@/lib/after-response";
import {
  changePassword,
  confirmTotpEnrollment,
  deleteAccount,
  disableTotp,
  endOtherSessions,
  endSessionByRef,
  regenerateRecoveryCodes,
  startTotpEnrollment,
  updateProfile,
} from "@/lib/auth/service";
import { db } from "@/lib/db";
import { clearSessionCookie, getCtx, requireUser, setSessionCookie } from "@/lib/request";
import { formObject, keepValues, type FormState } from "./types";

export interface TotpStartState extends FormState {
  secret?: string;
  uri?: string;
  qr?: string;
  recoveryCodes?: string[];
  step?: "scan" | "codes";
}

export async function updateProfileAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { user } = await requireUser("/profil/danni");
  const r = await updateProfile(db(), await getCtx(), user.id, formObject(form));
  if (!r.ok) return { ok: false, message: r.message, field: r.field, values: keepValues(form, ["fullName", "phone"]), at: Date.now() };
  revalidatePath("/profil", "layout");
  return { ok: true, message: "Данните са запазени.", at: Date.now() };
}

export async function changePasswordAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { user, session } = await requireUser("/profil/sigurnost");
  const r = await changePassword(db(), await getCtx(), user.id, session.idHash, { current: form.get("current"), next: form.get("next") });
  if (!r.ok) return { ok: false, message: r.message, field: r.field, at: Date.now() };
  await setSessionCookie(r.sessionToken);
  flushEmailsLater();
  revalidatePath("/profil/sigurnost");
  return { ok: true, message: "Паролата е сменена. Излязохте от всички други устройства.", at: Date.now() };
}

export async function startTotpAction(): Promise<TotpStartState> {
  const { user } = await requireUser("/profil/sigurnost");
  const r = await startTotpEnrollment(db(), await getCtx(), user.id);
  if (!r.ok) return { ok: false, message: r.message };
  const qr = await QRCode.toDataURL(r.uri, { margin: 1, width: 240, color: { dark: "#211848", light: "#ffffff" } });
  return { ok: true, message: "", secret: r.secret, uri: r.uri, qr, step: "scan" };
}

export async function confirmTotpAction(prev: TotpStartState | null, form: FormData): Promise<TotpStartState> {
  const { user } = await requireUser("/profil/sigurnost");
  const r = await confirmTotpEnrollment(db(), await getCtx(), user.id, form.get("code"));
  if (!r.ok) return { ...(prev ?? { ok: false, message: "" }), ok: false, message: r.message, field: r.field, at: Date.now() };
  flushEmailsLater();
  return { ok: true, message: "Двуфакторното влизане е включено.", recoveryCodes: r.recoveryCodes, step: "codes", at: Date.now() };
}

export async function disableTotpAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { user } = await requireUser("/profil/sigurnost");
  const r = await disableTotp(db(), await getCtx(), user.id, { password: form.get("password"), code: form.get("code") });
  if (!r.ok) return { ok: false, message: r.message, at: Date.now() };
  flushEmailsLater();
  revalidatePath("/profil/sigurnost");
  return { ok: true, message: "Двуфакторното влизане е изключено.", at: Date.now() };
}

export async function regenerateCodesAction(_prev: TotpStartState | null, form: FormData): Promise<TotpStartState> {
  const { user } = await requireUser("/profil/sigurnost");
  const r = await regenerateRecoveryCodes(db(), await getCtx(), user.id, { password: form.get("password"), code: form.get("code") });
  if (!r.ok) return { ok: false, message: r.message, at: Date.now() };
  return { ok: true, message: "Новите кодове са готови. Старите вече не работят.", recoveryCodes: r.recoveryCodes, step: "codes", at: Date.now() };
}

export async function endSessionAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { user } = await requireUser("/profil/sigurnost");
  const ok = await endSessionByRef(db(), await getCtx(), user.id, String(form.get("ref") ?? ""));
  revalidatePath("/profil/sigurnost");
  return { ok, message: ok ? "Устройството е отписано." : "Сесията вече не е активна.", at: Date.now() };
}

export async function endOtherSessionsAction(_prev: FormState | null): Promise<FormState> {
  const { user, session } = await requireUser("/profil/sigurnost");
  const n = await endOtherSessions(db(), await getCtx(), user.id, session.idHash);
  revalidatePath("/profil/sigurnost");
  return { ok: true, message: n ? `Отписахме ${n} ${n === 1 ? "устройство" : "устройства"}.` : "Няма други активни устройства.", at: Date.now() };
}

export async function deleteAccountAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { user } = await requireUser("/profil/danni");
  if (form.get("confirm") !== "ИЗТРИЙ") return { ok: false, message: "Напишете ИЗТРИЙ, за да потвърдите.", field: "confirm", at: Date.now() };
  const r = await deleteAccount(db(), await getCtx(), user.id, form.get("password"));
  if (!r.ok) return { ok: false, message: r.message, field: r.field, at: Date.now() };
  await clearSessionCookie();
  redirect("/?deleted=1");
}
