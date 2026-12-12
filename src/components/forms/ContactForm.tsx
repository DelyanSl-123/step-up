"use client";
import { useActionState, useEffect, useRef } from "react";
import { contactAction } from "@/app/actions/contact";
import type { FormState } from "@/app/actions/types";
import { Field, Honeypot, TextArea, TextInput } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Turnstile, type TurnstileHandle } from "@/components/ui/Turnstile";

export function ContactForm({ siteKey, fake, topics, initialTopic }: { siteKey: string; fake: boolean; topics: Record<string, string>; initialTopic: string }) {
  const [state, action] = useActionState<FormState | null, FormData>(contactAction, null);
  const captcha = useRef<TurnstileHandle>(null);
  const status = useRef<HTMLDivElement>(null);
  const v = state?.values ?? {};
  const err = (f: string) => (state && !state.ok && state.field === f ? state.message : null);

  useEffect(() => {
    if (!state) return;
    if (!state.ok) captcha.current?.reset();
    status.current?.focus();
  }, [state]);

  if (state?.ok) {
    return (
      <div ref={status} tabIndex={-1} role="status" className="card bg-mint-100 p-8 outline-none">
        <p className="font-display text-2xl font-bold text-plum-900">Съобщението е изпратено 🎉</p>
        <p className="mt-2 text-plum-900">{state.message}</p>
      </div>
    );
  }

  return (
    <form action={action} className="relative grid gap-5" noValidate>
      <Honeypot />
      <div ref={status} tabIndex={-1} className="outline-none">
        {state && !state.ok && !state.field && <p role="alert" className="rounded-[var(--radius-sm)] bg-danger-bg p-3 font-medium text-danger">{state.message}</p>}
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Име *" name="name" error={err("name")}>
          <TextInput name="name" autoComplete="name" required maxLength={100} defaultValue={v.name} error={err("name")} />
        </Field>
        <Field label="Имейл *" name="email" error={err("email")}>
          <TextInput name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={v.email} error={err("email")} />
        </Field>
        <Field label="Телефон" name="phone" error={err("phone")}>
          <TextInput name="phone" type="tel" autoComplete="tel" maxLength={20} defaultValue={v.phone} error={err("phone")} />
        </Field>
        <Field label="Тема *" name="topic" error={err("topic")}>
          <select id="topic" name="topic" className="field-input" defaultValue={v.topic ?? initialTopic}>
            {Object.entries(topics).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Съобщение *" name="message" error={err("message")}>
        <TextArea name="message" required minLength={10} maxLength={4000} defaultValue={v.message} error={err("message")} />
      </Field>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="consent" required className="mt-0.5 size-5 accent-plum-800" aria-invalid={err("consent") ? true : undefined} />
        <span>Съгласен/на съм данните ми да се използват, за да ми отговорите. <a href="/poveritelnost" className="font-semibold text-plum-800 underline">Политика за поверителност</a></span>
      </label>
      {err("consent") && <p className="field-error -mt-3" role="alert">{err("consent")}</p>}
      <Turnstile ref={captcha} siteKey={siteKey} action="contact" fake={fake} />
      <div><SubmitButton label="Изпрати съобщението" pendingLabel="Изпращане…" /></div>
    </form>
  );
}
