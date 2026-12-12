export interface FormState {
  ok: boolean;
  message: string;
  field?: string;
  values?: Record<string, string>;
  captchaRequired?: boolean;
  at?: number;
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

export function formObject(form: FormData): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") o[k] = v;
  return o;
}
