"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { FormState } from "@/app/actions/types";
import { SubmitButton } from "./SubmitButton";

/** A form for a server action that shows the result above the fields and resets on success. */
export function StateForm({
  action,
  children,
  submitLabel,
  pendingLabel,
  submitClass = "btn-primary",
  resetOnSuccess = false,
  className = "grid gap-5",
  confirmText,
}: {
  action: (prev: FormState | null, form: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  submitClass?: string;
  resetOnSuccess?: boolean;
  className?: string;
  confirmText?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  const msg = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!state) return;
    if (state.ok && resetOnSuccess) form.current?.reset();
    msg.current?.focus();
  }, [state, resetOnSuccess]);
  return (
    <form ref={form} action={formAction} className={className} onSubmit={(e) => { if (confirmText && !window.confirm(confirmText)) e.preventDefault(); }}>
      <div ref={msg} tabIndex={-1} className="outline-none empty:hidden">
        {state?.message && (
          <p role={state.ok ? "status" : "alert"} className={`rounded-[var(--radius-sm)] p-3 font-medium ${state.ok ? "bg-mint-100 text-mint-900" : "bg-danger-bg text-danger"}`}>
            {state.message}
          </p>
        )}
      </div>
      {children}
      <div><SubmitButton label={submitLabel} pendingLabel={pendingLabel} className={submitClass} /></div>
    </form>
  );
}
