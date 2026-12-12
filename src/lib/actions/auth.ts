"use client";
import { SITE_URL } from "@/lib/config";
import { newPasswordProblem } from "@/lib/password";
import { authMessage, rpc, supabase } from "@/lib/supabase";
import type { FormState } from "@/lib/types";
import { attempt, fail, keepValues, ok, safeNext, str } from "./util";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function afterPassword(next: string | null): Promise<FormState> {
  const sb = supabase();
  const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.nextLevel === "aal2" && data.currentLevel !== "aal2") {
    return ok("", { redirect: `/vhod/kod/${next ? `?next=${encodeURIComponent(next)}` : ""}` });
  }
  const me = await rpc<{ role: string } | null>("me");
  return ok("", { redirect: next ?? (me?.role === "admin" ? "/admin/" : "/profil/") });
}

export async function loginAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const email = str(form, "email").toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = safeNext(str(form, "next"));
  if (!EMAIL_RE.test(email)) return fail("Въведете валиден имейл.", "email", { values: { email } });
  if (!password) return fail("Въведете паролата си.", "password", { values: { email } });
  return attempt(async () => {
    const { error } = await supabase().auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: str(form, "captchaToken") || undefined },
    });
    if (error) return fail(authMessage(error), undefined, { values: { email } });
    return afterPassword(next);
  });
}

export async function registerAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const values = keepValues(form, ["fullName", "email", "phone"]);
  if (str(form, "website")) return ok("Проверете имейла си – изпратихме ви линк за потвърждение."); // honeypot
  const fullName = str(form, "fullName");
  const email = str(form, "email").toLowerCase();
  const phone = str(form, "phone");
  const password = String(form.get("password") ?? "");
  if (fullName.length < 2 || fullName.length > 100) return fail("Име: между 2 и 100 знака.", "fullName", { values });
  if (!EMAIL_RE.test(email) || email.length > 254) return fail("Въведете валиден имейл.", "email", { values });
  if (phone && !/^\+?[0-9 ]{6,20}$/.test(phone)) return fail("Телефон: само цифри, интервали и + (6–20 знака).", "phone", { values });
  const pw = await newPasswordProblem(password, email);
  if (pw) return fail(pw, "password", { values });
  if (form.get("acceptTerms") !== "on") return fail("Моля, приемете общите условия.", "acceptTerms", { values });
  return attempt(async () => {
    const { data, error } = await supabase().auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, phone: phone || null },
        emailRedirectTo: `${SITE_URL}/vhod/?confirmed=1`,
        captchaToken: str(form, "captchaToken") || undefined,
      },
    });
    if (error) return fail(authMessage(error), error.code === "weak_password" ? "password" : undefined, { values });
    if (data.session) return ok("Профилът е създаден!", { redirect: safeNext(str(form, "next")) ?? "/profil/" });
    return ok("Почти готово! Изпратихме ви имейл с линк за потвърждение. Отворете го, за да влезете.");
  });
}

/** 6 digits = code from the authenticator app; anything else = a recovery code. */
export async function verifyCodeAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const code = str(form, "code").replace(/\s/g, "");
  const next = safeNext(str(form, "next"));
  if (!code) return fail("Въведете кода.", "code");
  return attempt(async () => {
    const sb = supabase();
    if (/^\d{6}$/.test(code)) {
      const { data: factors, error: fe } = await sb.auth.mfa.listFactors();
      if (fe) return fail(authMessage(fe));
      const factor = factors?.totp.find((f) => f.status === "verified");
      if (!factor) return afterPassword(next);
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (error) return fail(authMessage(error), "code");
      return afterPassword(next);
    }
    const used = await rpc<boolean>("recovery_code_use", { p_code: code });
    if (!used) return fail("Грешен код. Въведете 6 цифри от приложението или неизползван код за възстановяване.", "code");
    await sb.auth.refreshSession();
    return ok("Кодът за възстановяване е приет и приложението за удостоверяване е премахнато. Настройте ново сега.", {
      redirect: "/profil/sigurnost/?recovered=1",
    });
  }, "code");
}

export async function forgotAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const email = str(form, "email").toLowerCase();
  if (str(form, "website")) return ok(FORGOT_OK);
  if (!EMAIL_RE.test(email)) return fail("Въведете валиден имейл.", "email", { values: { email } });
  return attempt(async () => {
    const { error } = await supabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${SITE_URL}/nova-parola/`,
      captchaToken: str(form, "captchaToken") || undefined,
    });
    // The same answer whether the e-mail has an account or not.
    if (error && error.code !== "user_not_found") return fail(authMessage(error), undefined, { values: { email } });
    return ok(FORGOT_OK);
  });
}
const FORGOT_OK = "Ако има профил с този имейл, ще получите линк за нова парола до няколко минути. Проверете и папка „Спам“.";

/** New password after the link from the e-mail (the link signed the person in). */
export async function resetAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const password = String(form.get("password") ?? "");
  return attempt(async () => {
    const sb = supabase();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) return fail("Линкът е невалиден, вече е използван или е изтекъл.");
    const pw = await newPasswordProblem(password, u.user.email);
    if (pw) return fail(pw, "password");
    const { error } = await sb.auth.updateUser({ password });
    if (error) return fail(authMessage(error), "password");
    await sb.auth.signOut({ scope: "others" });
    return ok("Паролата е сменена. Излязохте от всички други устройства.", { redirect: "/profil/" });
  });
}
