"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import type { Loaded } from "@/lib/live";

/** Reads the page's query string as a plain object. */
export function useParamsObject(): Record<string, string> {
  const sp = useSearchParams();
  return Object.fromEntries([...sp.entries()].filter(([, v]) => v));
}

/** A filter form that changes the query string without reloading the page. */
export function GetForm({ children, className, label }: { children: ReactNode; className?: string; label: string }) {
  const router = useRouter();
  const path = usePathname();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(e.currentTarget).entries()) if (typeof v === "string" && v.trim()) params.set(k, v.trim());
    const qs = params.toString();
    router.push(qs ? `${path}?${qs}` : path);
  };
  return <form role="search" aria-label={label} className={className} onSubmit={onSubmit}>{children}</form>;
}

/** Shows a spinner, an error or the loaded data. */
export function Load<T>({ state, children }: { state: Loaded<T>; children: (data: T) => ReactNode }) {
  if (state.data != null) return <>{children(state.data)}</>;
  if (state.error) {
    return (
      <div role="alert" className="rounded-[var(--radius-md)] bg-danger-bg p-4 text-danger">
        {state.error} <button type="button" className="ml-2 font-semibold underline" onClick={state.reload}>Опитай пак</button>
      </div>
    );
  }
  return (
    <p role="status" className="flex items-center gap-3 py-10 text-muted">
      <span className="inline-block size-6 animate-spin rounded-full border-4 border-lavender-200 border-t-plum-800" aria-hidden="true" />
      Зареждане…
    </p>
  );
}
