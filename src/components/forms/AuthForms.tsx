"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { forgotAction, loginAction, registerAction, resetAction, verifyCodeAction } from "@/lib/actions/auth";
import { useAuth } from "@/lib/auth";
import { TURNSTILE_SITE_KEY } from "@/lib/config";
import type { FormState } from "@/lib/types";
import { Field, Honeypot, TextInput } from "@/components/ui/Field";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Turnstile, type TurnstileHandle } from "@/components/ui/Turnstile";

function useFormFeedback(state: FormState | null) {
  const captcha = useRef<TurnstileHandle>(null);
  const alert = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { refresh } = useAuth();
  const handled = useRef<FormState | null>(null);
  useEffect(() => {
    if (!state || handled.current === state) return;
    handled.current = state;
    if (state.ok && state.redirect) {
      // Load the new sign-in state first, so the next page does not see the old one.
      const to = state.redirect;
      void refresh().finally(() => router.replace(to));
      return;
    }
    if (!state.ok) captcha.current?.reset();
    alert.current?.focus();
  }, [state, router, refresh]);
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

/** Cloudflare Turnstile, only when a site key is configured (Supabase Auth checks the token). */
function Captcha({ action, refEl }: { action: string; refEl: React.Ref<TurnstileHandle> }) {
  if (!TURNSTILE_SITE_KEY) return null;
  return <Turnstile ref={refEl} siteKey={TURNSTILE_SITE_KEY} action={action} />;
}

export function LoginForm({ next }: { next: string | null }) {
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
      <Captcha refEl={captcha} action="login" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SubmitButton label="Вход" pendingLabel="Влизане…" />
        <Link href="/zabravena-parola/" className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">Забравена парола?</Link>
      </div>
    </form>
  );
}

export function RegisterForm({ next }: { next: string | null }) {
  const [state, action] = useActionState<FormState | null, FormData>(registerAction, null);
  const { captcha, alert, err, general } = useFormFeedback(state);
  const v = state?.values ?? {};
  if (state?.ok && !state.redirect) {
    return (
      <div className="grid gap-4">
        <Alert refEl={alert} message={state.message} ok />
        <p className="text-muted">Не виждате имейла? Проверете папка „Спам“ или „Промоции“. Линкът важи 24 часа.</p>
      </div>
    );
  }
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
        <span>Приемам <Link href="/obshti-usloviya/" className="font-semibold text-plum-800 underline">общите условия</Link> и <Link href="/poveritelnost/" className="font-semibold text-plum-800 underline">политиката за поверителност</Link>.</span>
      </label>
      {err("acceptTerms") && <p id="acceptTerms-error" className="field-error -mt-3" role="alert">{err("acceptTerms")}</p>}
      <Captcha refEl={captcha} action="register" />
      <SubmitButton label="Създай профил" pendingLabel="Създаване…" />
    </form>
  );
}

export function TwoFactorForm({ next }: { next: string | null }) {
  const [state, action] = useActionState<FormState | null, FormData>(verifyCodeAction, null);
  const { alert, err, general } = useFormFeedback(state);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Alert refEl={alert} message={general} />
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Код от приложението" name="code" error={err("code")} hint="6 цифри от Google Authenticator, Microsoft Authenticator и др. Ако нямате телефона, въведете код за възстановяване (напр. ABCDE-FGHIJ).">
        <TextInput name="code" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={20} error={err("code")} hint className="field-input font-display text-2xl tracking-[0.3em]" />
      </Field>
      <SubmitButton label="Потвърди" pendingLabel="Проверка…" />
    </form>
  );
}

export function ForgotForm() {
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
      <Captcha refEl={captcha} action="reset" />
      <SubmitButton label="Изпрати линк" pendingLabel="Изпращане…" />
    </form>
  );
}

export function ResetForm() {
  const [state, action] = useActionState<FormState | null, FormData>(resetAction, null);
  const { alert, err, general } = useFormFeedback(state);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Alert refEl={alert} message={general} />
      <PasswordInput name="password" label="Нова парола" autoComplete="new-password" withRules error={err("password")} />
      <SubmitButton label="Запази новата парола" pendingLabel="Запазване…" />
    </form>
  );
}
