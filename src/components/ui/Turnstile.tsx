"use client";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
  }
}

export interface TurnstileHandle { reset: () => void }

let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * Cloudflare Turnstile, rendered explicitly. Puts the token in a hidden
 * "captchaToken" field, which Supabase Auth verifies with Cloudflare. Tokens are
 * single-use, so the form calls reset() after a failed submit.
 */
export function Turnstile({ siteKey, action, ref }: { siteKey: string; action: string; ref?: Ref<TurnstileHandle> }) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);

  useImperativeHandle(ref, () => ({
    reset: () => {
      setToken("");
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    },
  }), []);

  useEffect(() => {
    if (!box.current) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(box.current, {
          sitekey: siteKey,
          action,
          theme: "auto",
          language: "bg",
          callback: (t: string) => setToken(t),
          "expired-callback": () => setToken(""),
          "error-callback": () => setToken(""),
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, action]);

  return (
    <div className="min-h-[65px]">
      <input type="hidden" name="captchaToken" value={token} />
      <div ref={box} className="max-w-full overflow-hidden" />
      {failed && <p className="field-error" role="alert">Проверката срещу ботове не се зареди. Проверете връзката и презаредете страницата.</p>}
    </div>
  );
}
