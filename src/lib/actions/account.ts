"use client";
import { newPasswordProblem } from "@/lib/password";
import { authMessage, rpc, supabase } from "@/lib/supabase";
import type { FormState } from "@/lib/types";
import { attempt, fail, keepValues, ok, str } from "./util";

export async function updateProfileAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const values = keepValues(form, ["fullName", "phone"]);
  return attempt(async () => {
    await rpc("update_profile", { p_full_name: str(form, "fullName"), p_phone: str(form, "phone") || null });
    return ok("Данните са запазени.", { values });
  });
}

/** Current password + new one. Other devices are signed out afterwards. */
export async function changePasswordAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  return attempt(async () => {
    const sb = supabase();
    const { data: u } = await sb.auth.getUser();
    if (!current) return fail("Въведете текущата си парола.", "current");
    const pw = await newPasswordProblem(next, u.user?.email);
    if (pw) return fail(pw, "next");
    if (!(await rpc<boolean>("verify_password", { p_password: current }))) return fail("Текущата парола е грешна.", "current");
    const { error } = await sb.auth.updateUser({ password: next, current_password: current });
    if (error) return fail(authMessage(error), "next");
    await sb.auth.signOut({ scope: "others" });
    return ok("Паролата е сменена. Излязохте от всички други устройства.");
  });
}

export async function deleteAccountAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  if (str(form, "confirm") !== "ИЗТРИЙ") return fail("Напишете ИЗТРИЙ, за да потвърдите.", "confirm");
  return attempt(async () => {
    await rpc("delete_account", { p_password: String(form.get("password") ?? "") });
    await supabase().auth.signOut({ scope: "local" });
    return ok("Профилът е изтрит.", { redirect: "/?deleted=1" });
  }, "password");
}

export async function endDeviceAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  return attempt(async () => {
    const done = await rpc<boolean>("end_device", { p_id: str(form, "id") });
    window.dispatchEvent(new Event("stepup:changed"));
    return done ? ok("Устройството е отписано.") : fail("Сесията вече не е активна.");
  });
}

export async function endOtherDevicesAction(): Promise<FormState> {
  return attempt(async () => {
    const { error } = await supabase().auth.signOut({ scope: "others" });
    if (error) return fail(authMessage(error));
    window.dispatchEvent(new Event("stepup:changed"));
    return ok("Всички други устройства са отписани.");
  });
}
