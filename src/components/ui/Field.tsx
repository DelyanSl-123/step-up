import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

export function Field({ label, name, error, hint, children }: { label: string; name: string; error?: string | null; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div>
      <label htmlFor={name} className="field-label">{label}</label>
      {children}
      {hint && <p id={`${name}-hint`} className="field-hint">{hint}</p>}
      {error && <p id={`${name}-error`} className="field-error" role="alert">{error}</p>}
    </div>
  );
}

export function describedBy(name: string, error?: string | null, hint?: boolean) {
  return [hint ? `${name}-hint` : null, error ? `${name}-error` : null].filter(Boolean).join(" ") || undefined;
}

export function TextInput({ name, error, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { name: string; error?: string | null; hint?: boolean }) {
  return <input id={name} name={name} className="field-input" aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, error, hint)} {...rest} />;
}

export function TextArea({ name, error, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { name: string; error?: string | null }) {
  return <textarea id={name} name={name} className="field-input min-h-36 py-3" aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, error)} {...rest} />;
}

/** Hidden from people, tempting for bots. Filled → the request is dropped. */
export function Honeypot() {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label htmlFor="website">Уебсайт (не попълвайте)</label>
      <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
    </div>
  );
}
