"use server";
import { flushEmailsLater } from "@/lib/after-response";
import { defaultDeps } from "@/lib/auth/service";
import { submitContact } from "@/lib/contact";
import { db } from "@/lib/db";
import { getCtx } from "@/lib/request";
import { formObject, keepValues, type FormState } from "./types";

export async function contactAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const r = await submitContact(db(), await getCtx(), formObject(form), defaultDeps());
  if (!r.ok) return { ok: false, message: r.message, field: r.field, values: keepValues(form, ["name", "email", "phone", "topic", "message"]), at: Date.now() };
  flushEmailsLater();
  return { ok: true, message: "Благодарим! Получихме съобщението ви и ще отговорим скоро.", at: Date.now() };
}
