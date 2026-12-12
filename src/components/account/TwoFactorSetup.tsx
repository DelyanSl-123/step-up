"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { confirmEnrollmentAction, regenerateCodesAction, startEnrollment, type CodesState, type Enrollment } from "@/lib/actions/mfa";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { SubmitButton } from "@/components/ui/SubmitButton";

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `Step Up with Plamy – кодове за възстановяване\nВсеки код работи веднъж.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "stepup-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="rounded-[var(--radius-md)] bg-warn-bg p-5" role="region" aria-label="Кодове за възстановяване">
      <p className="font-bold text-ink">Запазете тези 10 кода на сигурно място. Показваме ги само веднъж.</p>
      <p className="mt-1 text-sm text-ink">С тях влизате, ако загубите телефона. Всеки код работи веднъж.</p>
      <ul className="mt-4 grid grid-cols-2 gap-2 font-mono text-lg" data-testid="recovery-codes">
        {codes.map((c) => <li key={c} className="rounded-lg bg-white px-3 py-2 text-center">{c}</li>)}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-dark btn-sm" onClick={async () => { await navigator.clipboard.writeText(codes.join("\n")); setCopied(true); }}>{copied ? "Копирани ✓" : "Копирай"}</button>
        <button type="button" className="btn-outline btn-sm" onClick={download}>Изтегли .txt</button>
      </div>
      <label className="mt-4 flex items-center gap-3 font-semibold">
        <input type="checkbox" className="size-5 accent-plum-800" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Запазих кодовете
      </label>
      {saved && <button type="button" onClick={onDone} className="btn-primary btn-sm mt-4">Готово</button>}
    </div>
  );
}

/** Adds an authenticator app: QR code, then the first 6-digit code. */
export function TwoFactorSetup({ onCodes }: { onCodes: (codes: string[]) => void }) {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [state, confirm] = useActionState<CodesState | null, FormData>(async (prev, form) => {
    const r = await confirmEnrollmentAction(prev, form);
    if (r.ok && r.codes) onCodes(r.codes);
    return r;
  }, null);
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (enrollment) codeRef.current?.focus(); }, [enrollment]);

  if (!enrollment) {
    return (
      <div>
        {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
        <button
          type="button"
          className="btn-primary"
          disabled={loading}
          onClick={async () => {
            setLoading(true);
            const r = await startEnrollment();
            setLoading(false);
            if (r.ok) { setEnrollment(r.enrollment); setError(null); } else setError(r.message);
          }}
        >
          {loading ? "Подготовка…" : "Включи двуфакторно влизане"}
        </button>
      </div>
    );
  }
  const groups = enrollment.secret.match(/.{1,4}/g)?.join(" ") ?? "";
  const bad = state && !state.ok;
  return (
    <div className="grid gap-6 md:grid-cols-[240px_1fr]">
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={enrollment.qr} alt="QR код за приложението за удостоверяване" width={240} height={240} className="rounded-[var(--radius-sm)] border-2 border-lavender-200 bg-white" />
      </div>
      <div className="grid content-start gap-4">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Инсталирайте Google Authenticator, Microsoft Authenticator, 1Password или Aegis.</li>
          <li>Сканирайте QR кода. На телефон: <a href={enrollment.uri} className="font-semibold text-plum-800 underline">отворете приложението директно</a> или въведете ключа ръчно:</li>
        </ol>
        <p className="rounded-[var(--radius-sm)] bg-lavender-50 p-3 font-mono text-lg tracking-wider break-all" data-testid="totp-secret" aria-label="Таен ключ">{groups}</p>
        <form action={confirm} className="grid gap-3">
          <input type="hidden" name="factorId" value={enrollment.factorId} />
          <label htmlFor="enroll-code" className="field-label">3. Въведете 6-цифрения код от приложението</label>
          <input ref={codeRef} id="enroll-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required className="field-input max-w-48 font-display text-2xl tracking-[0.3em]" aria-invalid={bad ? true : undefined} aria-describedby={bad ? "enroll-error" : undefined} />
          {bad && <p id="enroll-error" role="alert" className="field-error">{state.message}</p>}
          <div><SubmitButton label="Потвърди и включи" pendingLabel="Проверка…" /></div>
        </form>
      </div>
    </div>
  );
}

export function RegenerateCodes({ onCodes }: { onCodes: (codes: string[]) => void }) {
  const [state, action] = useActionState<CodesState | null, FormData>(async (prev, form) => {
    const r = await regenerateCodesAction(prev, form);
    if (r.ok && r.codes) onCodes(r.codes);
    return r;
  }, null);
  return (
    <form action={action} className="grid gap-3">
      {state && !state.ok && <p role="alert" className="text-danger">{state.message}</p>}
      <PasswordInput name="password" label="Парола" />
      <div>
        <label htmlFor="regen-code" className="field-label">Код от приложението</label>
        <input id="regen-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="field-input max-w-48" />
      </div>
      <div><SubmitButton label="Нови кодове" className="btn-dark btn-sm" /></div>
    </form>
  );
}
