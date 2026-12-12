"use client";
import { authMessage, rpc, supabase } from "@/lib/supabase";
import type { FormState } from "@/lib/types";
import { attempt, fail, ok, str } from "./util";

export interface Enrollment {
  factorId: string;
  qr: string;
  secret: string;
  uri: string;
}

/** Form result that may carry fresh recovery codes (shown once). */
export interface CodesState extends FormState {
  codes?: string[];
}

const digits = (v: string) => v.replace(/\s+/g, "");

async function totpFactors() {
  const { data, error } = await supabase().auth.mfa.listFactors();
  if (error) throw error;
  return data.all.filter((f) => f.factor_type === "totp");
}

/** Starts adding an authenticator: QR code + secret. Earlier unfinished attempts are removed first. */
export async function startEnrollment(): Promise<{ ok: true; enrollment: Enrollment } | { ok: false; message: string }> {
  try {
    const sb = supabase();
    for (const f of await totpFactors()) {
      if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `Step Up ${new Date().toISOString().slice(0, 16)}`, issuer: "Step Up with Plamy" });
    if (error || !data) return { ok: false, message: authMessage(error) };
    return { ok: true, enrollment: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri } };
  } catch (e) {
    return { ok: false, message: authMessage(e as { code?: string; message?: string }) };
  }
}

async function verify(factorId: string, code: string): Promise<string | null> {
  if (!/^\d{6}$/.test(code)) return "Въведете 6-цифрения код от приложението.";
  const { error } = await supabase().auth.mfa.challengeAndVerify({ factorId, code });
  return error ? authMessage(error) : null;
}

/** Confirms the first code; the session becomes aal2 and we create the recovery codes. */
export async function confirmEnrollmentAction(_prev: CodesState | null, form: FormData): Promise<CodesState> {
  return attempt(async () => {
    const problem = await verify(str(form, "factorId"), digits(str(form, "code")));
    if (problem) return fail(problem, "code");
    const codes = await rpc<string[]>("recovery_codes_create");
    return { ...ok("Двуфакторното влизане е включено."), codes };
  }, "code") as Promise<CodesState>;
}

async function checkPasswordAndCode(form: FormData): Promise<{ problem: FormState } | { factorId: string }> {
  const password = String(form.get("password") ?? "");
  if (!password) return { problem: fail("Въведете паролата си.", "password") };
  if (!(await rpc<boolean>("verify_password", { p_password: password }))) return { problem: fail("Грешна парола.", "password") };
  const factor = (await totpFactors()).find((f) => f.status === "verified");
  if (!factor) return { problem: fail("Двуфакторното влизане не е включено.") };
  const problem = await verify(factor.id, digits(str(form, "code")));
  if (problem) return { problem: fail(problem, "code") };
  return { factorId: factor.id };
}

/** New recovery codes; the old ones stop working. Needs the password and a fresh code. */
export async function regenerateCodesAction(_prev: CodesState | null, form: FormData): Promise<CodesState> {
  return attempt(async () => {
    const r = await checkPasswordAndCode(form);
    if ("problem" in r) return r.problem;
    const codes = await rpc<string[]>("recovery_codes_create");
    return { ...ok("Новите кодове са готови. Старите вече не работят."), codes };
  }) as Promise<CodesState>;
}

/** Turns 2FA off (customers only; the admin panel requires it). */
export async function disableTwoFactorAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  return attempt(async () => {
    const r = await checkPasswordAndCode(form);
    if ("problem" in r) return r.problem;
    const { error } = await supabase().auth.mfa.unenroll({ factorId: r.factorId });
    if (error) return fail(authMessage(error));
    await supabase().auth.refreshSession();
    return ok("Двуфакторното влизане е изключено.");
  });
}
