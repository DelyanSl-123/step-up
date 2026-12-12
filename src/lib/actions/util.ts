import { ApiError } from "@/lib/supabase";
import type { FormState } from "@/lib/types";

export function str(form: FormData, k: string): string {
  const v = form.get(k);
  return typeof v === "string" ? v.trim() : "";
}

/** Values to put back into the form after an error (never passwords or tokens). */
export function keepValues(form: FormData, names: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of names) {
    const v = form.get(n);
    if (typeof v === "string") out[n] = v.slice(0, 4000);
  }
  return out;
}

export const ok = (message: string, extra: Partial<FormState> = {}): FormState => ({ ok: true, message, at: Date.now(), ...extra });
export const fail = (message: string, field?: string, extra: Partial<FormState> = {}): FormState => ({ ok: false, message, field, at: Date.now(), ...extra });

/** Runs an API call and turns its error into a form message. */
export async function attempt(fn: () => Promise<FormState>, field?: string): Promise<FormState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) return fail(e.message, field);
    console.error(e);
    return fail("Нещо се обърка. Опитайте отново след малко.");
  }
}

/** Only paths inside this site; never "//evil.com" or "https://…". */
export function safeNext(v: string | null | undefined): string | null {
  if (!v || v.length > 300 || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(v)) return null;
  if (/^\/(vhod|registratsiya|nova-parola|zabravena-parola)/.test(v)) return null;
  return v;
}

/** Tells the pages that bookings or cards changed, so they reload their data. */
export function notifyChanged() {
  window.dispatchEvent(new Event("stepup:changed"));
}
