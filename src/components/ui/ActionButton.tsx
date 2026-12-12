"use client";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "./Toaster";

export interface ActionState {
  ok: boolean;
  message: string;
  at?: number;
}
type Action = (prev: ActionState | null, form: FormData) => Promise<ActionState>;

function Submit({ label, pendingLabel, className, disabled }: { label: string; pendingLabel?: string; className: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} aria-disabled={pending || disabled}>
      {pending ? (pendingLabel ?? "Момент…") : label}
    </button>
  );
}

/** A one-button form for a server action, with an accessible result message. */
export function ActionButton({
  action,
  fields,
  label,
  pendingLabel,
  className = "btn-primary btn-sm",
  confirmText,
  disabled,
  messageClassName = "",
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  pendingLabel?: string;
  className?: string;
  confirmText?: string;
  disabled?: boolean;
  messageClassName?: string;
}) {
  // Toast from the action itself: after a success the page refreshes and this
  // button may be gone before an effect could run.
  const [state, formAction] = useActionState<ActionState | null, FormData>(async (prev, form) => {
    const r = await action(prev, form);
    if (r.ok) toast(r.message);
    return r;
  }, null);
  const msgRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state && !state.ok) msgRef.current?.focus();
  }, [state]);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirmText && !window.confirm(confirmText)) e.preventDefault();
      }}
      className="inline-flex flex-col items-start gap-1.5"
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Submit label={label} pendingLabel={pendingLabel} className={className} disabled={disabled} />
      <p
        ref={msgRef}
        tabIndex={-1}
        role={state && !state.ok ? "alert" : "status"}
        aria-live="polite"
        className={`text-sm font-medium outline-none ${state ? (state.ok ? "text-mint-800" : "text-danger") : "sr-only"} ${messageClassName}`}
      >
        {state?.message ?? ""}
      </p>
    </form>
  );
}
