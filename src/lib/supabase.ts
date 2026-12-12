"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, isConfigured } from "./config";

let client: SupabaseClient | null = null;

/** One shared browser client. Sessions are kept in localStorage; links in e-mails use PKCE. */
export function supabase(): SupabaseClient {
  if (!isConfigured) throw new ApiError("Сайтът още не е свързан с базата данни.", "not_configured");
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce", storageKey: "stepup-auth" },
    global: { headers: { "x-client-info": "step-up-web" } },
  });
  return client;
}

/** An error whose message can be shown to people as is. */
export class ApiError extends Error {
  constructor(message: string, public code: string = "error") {
    super(message);
  }
}

const NETWORK = "Няма връзка със сървъра. Проверете интернета и опитайте отново.";

/** Calls a database function. Errors raised by our functions carry a Bulgarian message and a code in "hint". */
export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res;
  try {
    res = await supabase().rpc(fn, args);
  } catch {
    throw new ApiError(NETWORK, "network");
  }
  if (res.error) {
    const e = res.error as { message?: string; hint?: string | null; code?: string };
    if (e.code === "P0001" && e.message) throw new ApiError(e.message, e.hint ?? "error");
    if (e.code === "42501" || e.code === "PGRST301" || e.code === "PGRST303") throw new ApiError("Сесията ви е изтекла. Влезте отново.", "auth_required");
    if (!e.code || /fetch|network/i.test(e.message ?? "")) throw new ApiError(NETWORK, "network");
    console.error("rpc", fn, e);
    throw new ApiError("Нещо се обърка. Опитайте отново след малко.", e.code ?? "error");
  }
  return res.data as T;
}

/** Bulgarian messages for Supabase Auth errors (by error code). */
export function authMessage(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  const code = error?.code ?? "";
  const map: Record<string, string> = {
    invalid_credentials: "Грешен имейл или парола.",
    email_not_confirmed: "Първо потвърдете имейла си – изпратихме ви линк при регистрацията.",
    user_already_exists: "Вече има профил с този имейл. Влезте или поискайте нова парола.",
    email_exists: "Вече има профил с този имейл. Влезте или поискайте нова парола.",
    weak_password: "Паролата е твърде слаба или е изтичала в интернет. Изберете друга.",
    same_password: "Новата парола трябва да е различна от старата.",
    over_request_rate_limit: "Твърде много опити. Изчакайте малко и опитайте отново.",
    over_email_send_rate_limit: "Изпратихме много имейли за кратко. Опитайте отново след малко.",
    captcha_failed: "Проверката срещу ботове не мина. Опитайте отново.",
    mfa_verification_failed: "Грешен код. Проверете часа на телефона и опитайте отново.",
    mfa_challenge_expired: "Кодът изтече. Опитайте отново.",
    mfa_verification_rejected: "Кодът не беше приет. Опитайте отново.",
    session_expired: "Сесията ви е изтекла. Влезте отново.",
    session_not_found: "Сесията ви е изтекла. Влезте отново.",
    reauthentication_needed: "От съображения за сигурност въведете текущата си парола.",
    current_password_mismatch: "Текущата парола е грешна.",
    current_password_required: "Въведете текущата си парола.",
    signup_disabled: "Регистрацията временно е спряна.",
    email_address_invalid: "Въведете валиден имейл.",
    validation_failed: "Проверете въведените данни.",
    flow_state_expired: "Линкът е изтекъл. Поискайте нов.",
    otp_expired: "Линкът е изтекъл или вече е използван. Поискайте нов.",
  };
  if (map[code]) return map[code];
  if (error?.status === 429) return map.over_request_rate_limit;
  if (/fetch|network/i.test(error?.message ?? "")) return NETWORK;
  return "Нещо се обърка. Опитайте отново след малко.";
}
