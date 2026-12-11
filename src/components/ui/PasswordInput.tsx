"use client";
import { useState } from "react";
import { passwordProblems, PASSWORD_MESSAGES, PASSWORD_RULES } from "@/lib/auth/password";
import { Icon } from "./Icon";

/**
 * Password field with show/hide, paste allowed, the rules shown before typing and
 * live feedback from the same policy the server enforces.
 */
export function PasswordInput({
  name = "password",
  label = "Парола",
  autoComplete = "current-password",
  withRules = false,
  emailFieldId,
  error,
}: {
  name?: string;
  label?: string;
  autoComplete?: "current-password" | "new-password";
  withRules?: boolean;
  emailFieldId?: string;
  error?: string | null;
}) {
  const [show, setShow] = useState(false);
  const [value, setValue] = useState("");
  const email = emailFieldId && typeof document !== "undefined" ? (document.getElementById(emailFieldId) as HTMLInputElement | null)?.value : undefined;
  const problems = withRules && value ? passwordProblems(value, email).filter((p) => p !== "breached") : [];
  const live = problems.length ? PASSWORD_MESSAGES[problems[0]] : value && withRules ? "Паролата отговаря на правилата ✓" : "";
  const ids = [withRules ? `${name}-rules` : null, withRules ? `${name}-live` : null, error ? `${name}-error` : null].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <label htmlFor={name} className="field-label">{label}</label>
      {withRules && (
        <ul id={`${name}-rules`} className="mb-2 list-disc space-y-0.5 pl-5 text-sm text-muted">
          {PASSWORD_RULES.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      <div className="relative">
        <input
          id={name}
          name={name}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          required
          maxLength={128}
          className="field-input pr-14"
          aria-invalid={error ? true : undefined}
          aria-describedby={ids}
          onChange={(e) => setValue(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute top-1/2 right-1.5 grid size-11 -translate-y-1/2 place-items-center rounded-full text-plum-800 hover:bg-lavender-100"
          aria-label={show ? "Скрий паролата" : "Покажи паролата"}
          aria-pressed={show}
        >
          <Icon name={show ? "eyeOff" : "eye"} />
        </button>
      </div>
      {withRules && (
        <p id={`${name}-live`} aria-live="polite" className={`mt-1.5 min-h-5 text-sm font-medium ${problems.length ? "text-danger" : "text-mint-700"}`}>{live}</p>
      )}
      {error && <p id={`${name}-error`} className="field-error" role="alert">{error}</p>}
    </div>
  );
}
