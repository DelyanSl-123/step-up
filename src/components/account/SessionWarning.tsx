"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth, WARN_MS } from "@/lib/auth";

/**
 * Two minutes before the 30-minute idle sign-out, asks "Още ли сте тук?".
 * Activity in any tab counts (it is stored in localStorage, shared by the tabs).
 */
export function SessionWarning() {
  const { session, idleLeft, touch, signOut } = useAuth();
  const [left, setLeft] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const stayBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => {
      const l = idleLeft();
      setLeft(l);
      if (l === null) return;
      if (l <= WARN_MS && l > 0 && !dialog.current?.open) {
        dialog.current?.showModal();
        stayBtn.current?.focus();
      } else if (l > WARN_MS && dialog.current?.open) {
        dialog.current.close(); // another tab was used
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [session, idleLeft]);

  const secs = left !== null ? Math.max(0, Math.ceil(left / 1000)) : 120;
  return (
    <dialog ref={dialog} aria-labelledby="sw-title" aria-describedby="sw-desc" className="m-auto w-[min(92vw,440px)] rounded-[var(--radius-lg)] p-0 backdrop:bg-plum-900/70">
      <div className="p-7">
        <h2 id="sw-title" className="text-2xl font-bold">Още ли сте тук?</h2>
        <p id="sw-desc" className="mt-2 text-muted">
          Ще излезете след {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")} минути заради неактивност. Оставате ли?
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button ref={stayBtn} type="button" className="btn-primary" onClick={() => { touch(); dialog.current?.close(); }}>Оставам</button>
          <button type="button" className="btn-ghost" onClick={() => void signOut("expired")}>Изход</button>
        </div>
      </div>
    </dialog>
  );
}
