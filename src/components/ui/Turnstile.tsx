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

const FAKE_TOKEN = "fake-turnstile-pass";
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
 * "captchaToken" field. Tokens are single-use, so the form calls reset() after a
 * failed submit. In local/e2e "fake" mode no Cloudflare request is made.
 */
export function Turnstile({ siteKey, action, fake, ref }: { siteKey: string; action: string; fake?: boolean; ref?: Ref<TurnstileHandle> }) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState(fake ? FAKE_TOKEN : "");
  const [failed, setFailed] = useState(false);

  useImperativeHandle(ref, () => ({
    reset: () => {
      if (fake) return;
      setToken("");
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    },
  }), [fake]);

  useEffect(() => {
    if (fake || !box.current) return;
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
  }, [siteKey, action, fake]);

  return (
    <div className="min-h-[65px]">
      <input type="hidden" name="captchaToken" value={token} />
      {fake ? (
        <p className="text-xs text-muted" data-testid="captcha-fake">Проверка срещу ботове (тестов режим)</p>
      ) : (
        <div ref={box} className="max-w-full overflow-hidden" />
      )}
      {failed && <p className="field-error" role="alert">Проверката срещу ботове не се зареди. Проверете връзката и презаредете страницата.</p>}
    </div>
  );
}
