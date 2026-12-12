"use client";
import { useFormStatus } from "react-dom";

export function SubmitButton({ label, pendingLabel = "Момент…", className = "btn-primary" }: { label: string; pendingLabel?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-disabled={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}
