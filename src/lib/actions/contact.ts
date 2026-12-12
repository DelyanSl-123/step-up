"use client";
import { rpc } from "@/lib/supabase";
import { TOPICS } from "@/lib/contact-topics";
import type { FormState } from "@/lib/types";
import { attempt, fail, keepValues, ok, str } from "./util";

export async function contactAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const values = keepValues(form, ["name", "email", "phone", "topic", "message"]);
  const name = str(form, "name");
  const email = str(form, "email");
  const phone = str(form, "phone");
  const topic = str(form, "topic");
  const message = str(form, "message");
  if (name.length < 2 || name.length > 100) return fail("Име: между 2 и 100 знака.", "name", { values });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Въведете валиден имейл.", "email", { values });
  if (phone && !/^\+?[0-9 ()-]{6,20}$/.test(phone)) return fail("Невалиден телефон.", "phone", { values });
  if (!(topic in TOPICS)) return fail("Изберете тема.", "topic", { values });
  if (message.length < 10) return fail("Съобщението е твърде кратко (поне 10 знака).", "message", { values });
  if (message.length > 4000) return fail("Съобщението е твърде дълго (до 4000 знака).", "message", { values });
  if (form.get("consent") !== "on") return fail("Трябва да се съгласите с обработката на данните.", "consent", { values });
  const r = await attempt(async () => {
    await rpc("contact_send", { p_name: name, p_email: email, p_phone: phone || null, p_topic: topic, p_message: message, p_website: str(form, "website") });
    return ok("Благодарим! Получихме съобщението ви и ще отговорим скоро.");
  });
  return r.ok ? r : { ...r, values };
}
