"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { forgotAction, loginAction, registerAction, resetAction, verify2faAction } from "@/app/actions/auth";
import type { FormState } from "@/app/actions/types";
import { Field, Honeypot, TextInput } from "@/components/ui/Field";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Turnstile, type TurnstileHandle } from "@/components/ui/Turnstile";

type Captcha = { siteKey: string; fake: boolean };

function useFormFeedback(state: FormState | null) {
  const captcha = useRef<TurnstileHandle>(null);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!state) return;
    if (!state.ok) captcha.current?.reset();
    alert.current?.focus();
  }, [state]);
  const err = (f: string) => (state && !state.ok && state.field === f ? state.message : null);
  const general = state && !state.ok && !state.field ? state.message : null;
  return { captcha, alert, err, general };
}

function Alert({ refEl, message, ok }: { refEl: React.RefObject<HTMLDivElement | null>; message: string | null; ok?: boolean }) {
  return (
    <div ref={refEl} tabIndex={-1} className="outline-none">
      {message && (
        <p role={ok ? "status" : "alert"} className={`rounded-[var(--radius-sm)] p-3 font-medium ${ok ? "bg-mint-100 text-mint-900" : "bg-danger-bg text-danger"}`}>{message}</p>
      )}
    </div>
  );
}

export function LoginForm({ captcha: cfg, next, captchaNow = false }: { captcha: Captcha; next: string | null; captchaNow?: boolean }) {
  const [state, action] = useActionState<FormState | null, FormData>(loginAction, null);
  const { captcha, alert, err, general } = useFormFeedback(state);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Alert refEl={alert} message={general} />
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Имейл" name="email" error={err("email")}>
        <TextInput name="email" type="email" autoComplete="username" required maxLength={254} defaultValue={state?.values?.email} error={err("email")} />
      </Field>
      <PasswordInput name="password" label="Парола" autoComplete="current-password" error={err("password")} />
      {(captchaNow || state?.captchaRequired) && <Turnstile ref={captcha} siteKey={cfg.siteKey} action="login" fake={cfg.fake} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SubmitButton label="Вход" pendingLabel="Влизане…" />
        <Link href="/zabravena-parola" className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">Забравена парола?</Link>
      </div>
    </form>
  );
}

export function RegisterForm({ captcha: cfg, next }: { captcha: Captcha; next: string | null }) {
  const [state, action] = useActionState<FormState | null, FormData>(registerAction, null);
  const { captcha, alert, err, general } = useFormFeedback(state);
  const v = state?.values ?? {};
  return (
    <form action={action} className="relative grid gap-5" noValidate>
      <Honeypot />
      <Alert refEl={alert} message={general} />
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Име и фамилия" name="fullName" error={err("fullName")}>
        <TextInput name="fullName" autoComplete="name" required maxLength={100} defaultValue={v.fullName} error={err("fullName")} />
      </Field>
      <Field label="Имейл" name="email" error={err("email")}>
        <TextInput name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={v.email} error={err("email")} />
      </Field>
      <Field label="Телефон (по желание)" name="phone" error={err("phone")} hint="За спешни промени в графика.">
        <TextInput name="phone" type="tel" autoComplete="tel" maxLength={20} defaultValue={v.phone} error={err("phone")} hint />
      </Field>
      <PasswordInput name="password" label="Парола" autoComplete="new-password" withRules emailFieldId="email" error={err("password")} />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="acceptTerms" required className="mt-0.5 size-5 accent-plum-800" aria-invalid={err("acceptTerms") ? true : undefined} aria-describedby={err("acceptTerms") ? "acceptTerms-error" : undefined} />
        <span>Приемам <Link href="/obshti-usloviya" className="font-semibold text-plum-800 underline">общите условия</Link> и <Link href="/poveritelnost" className="font-semibold text-plum-800 underline">политиката за поверителност</Link>.</span>
      </label>
      {err("acceptTerms") && <p id="acceptTerms-error" className="field-error -mt-3" role="alert">{err("acceptTerms")}</p>}
      <Turnstile ref={captcha} siteKey={cfg.siteKey} action="register" fake={cfg.fake} />
      <SubmitButton label="Създай профил" pendingLabel="Създаване…" />
    </form>
  );
}

export function TwoFactorForm() {
  const [state, action] = useActionState<FormState | null, FormData>(verify2faAction, null);
  const { alert, err, general } = useFormFeedback(state);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Alert refEl={alert} message={general} />
      <Field label="Код от приложението" name="code" error={err("code")} hint="6 цифри от Google Authenticator, Microsoft Authenticator и др. Ако нямате телефона, въведете код за възстановяване (напр. ABCDE-FGHIJ).">
        <TextInput name="code" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={20} error={err("code")} hint className="field-input font-display text-2xl tracking-[0.3em]" />
      </Field>
      <SubmitButton label="Потвърди" pendingLabel="Проверка…" />
    </form>
  );
}

export function ForgotForm({ captcha: cfg }: { captcha: Captcha }) {
  const [state, action] = useActionState<FormState | null, FormData>(forgotAction, null);
  const { captcha, alert, err, general } = useFormFeedback(state);
  if (state?.ok) return <Alert refEl={alert} message={state.message} ok />;
  return (
    <form action={action} className="relative grid gap-5" noValidate>
      <Honeypot />
      <Alert refEl={alert} message={general} />
      <Field label="Имейл" name="email" error={err("email")}>
        <TextInput name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={state?.values?.email} error={err("email")} />
      </Field>
      <Turnstile ref={captcha} siteKey={cfg.siteKey} action="reset" fake={cfg.fake} />
      <SubmitButton label="Изпрати линк" pendingLabel="Изпращане…" />
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState<FormState | null, FormData>(resetAction, null);
  const { alert, err, general } = useFormFeedback(state);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Alert refEl={alert} message={general} />
      <input type="hidden" name="token" value={token} />
      <PasswordInput name="password" label="Нова парола" autoComplete="new-password" withRules error={err("password")} />
      <SubmitButton label="Запази новата парола" pendingLabel="Запазване…" />
    </form>
  );
}
