"use client";
import { useEffect, useState } from "react";

const EVENT = "stepup:toast";

/** Shows a short confirmation that survives the re-render after a server action. */
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

export function Toaster() {
  const [msg, setMsg] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setMsg({ text: (e as CustomEvent<string>).detail, id: Date.now() });
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 6000);
    return () => clearTimeout(t);
  }, [msg]);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 md:bottom-8">
      {msg && (
        <p key={msg.id} className="pointer-events-auto max-w-md rounded-full bg-plum-900 px-5 py-3 text-center font-semibold text-white shadow-pop animate-slide-in">
          {msg.text}
        </p>
      )}
    </div>
  );
}
