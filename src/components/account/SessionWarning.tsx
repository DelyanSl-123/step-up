"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const WARN_MS = 2 * 60_000;

/**
 * Asks the server how long the session has left (tabs and phone sleep make browser
 * timers unreliable). Two minutes before the idle limit it shows a dialog; signing
 * out in one tab signs out all tabs (BroadcastChannel).
 */
export function SessionWarning({ loginPath = "/vhod" }: { loginPath?: string }) {
  const [remaining, setRemaining] = useState<number | null>(null);
  const deadline = useRef<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const stayBtn = useRef<HTMLButtonElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const goLogin = useCallback(() => {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    // Full page load on purpose: drops all client state of the ended session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`${loginPath}?expired=1&next=${next}`);
  }, [loginPath]);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/session", { headers: { "X-Background": "1" }, cache: "no-store" });
      if (res.status === 401) {
        channel.current?.postMessage({ type: "expired", from: TAB_ID });
        goLogin();
        return;
      }
      const data = (await res.json()) as { remainingMs: number };
      deadline.current = Date.now() + data.remainingMs;
    } catch {
      /* offline: try again on the next tick */
    }
  }, [goLogin]);

  const stay = useCallback(async () => {
    const res = await fetch("/api/session", { method: "POST", cache: "no-store" });
    if (!res.ok) return goLogin();
    const data = (await res.json()) as { remainingMs: number };
    deadline.current = Date.now() + data.remainingMs;
    dialog.current?.close();
    channel.current?.postMessage({ type: "touched", from: TAB_ID });
  }, [goLogin]);

  useEffect(() => {
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel("stepup-auth");
      channel.current.onmessage = (e: MessageEvent<{ type: string; from: string }>) => {
        // Messages from this same tab are ignored: its own form is already on the way.
        if (!e.data || e.data.from === TAB_ID) return;
        const type = e.data.type;
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (type === "logout") window.location.assign(`${loginPath}?msg=logout`);
        if (type === "expired") goLogin();
        if (type === "touched") {
          dialog.current?.close();
          void poll();
        }
      };
    }
    void poll();
    const pollId = window.setInterval(poll, 60_000);
    const tick = window.setInterval(() => {
      if (deadline.current === null) return;
      const left = deadline.current - Date.now();
      setRemaining(left);
      if (left <= 0) void poll();
      else if (left <= WARN_MS && !dialog.current?.open) {
        dialog.current?.showModal();
        stayBtn.current?.focus();
      }
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(pollId);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      channel.current?.close();
    };
  }, [poll, goLogin, loginPath]);

  const secs = remaining !== null ? Math.max(0, Math.ceil(remaining / 1000)) : 120;
  return (
    <dialog ref={dialog} aria-labelledby="sw-title" aria-describedby="sw-desc" className="m-auto w-[min(92vw,440px)] rounded-[var(--radius-lg)] p-0 backdrop:bg-plum-900/70">
      <div className="p-7">
        <h2 id="sw-title" className="text-2xl font-bold">Още ли сте тук?</h2>
        <p id="sw-desc" className="mt-2 text-muted">
          Ще излезете след {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")} минути заради неактивност. Оставате ли?
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button ref={stayBtn} type="button" className="btn-primary" onClick={stay}>Оставам</button>
          <form action="/api/logout" method="post" onSubmit={() => broadcastLogout()}>
            <button type="submit" className="btn-ghost">Изход</button>
          </form>
        </div>
      </div>
    </dialog>
  );
}

/** Call on sign-out so other open tabs follow. */
const TAB_ID = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

function broadcast(type: "logout" | "expired" | "touched") {
  if (!("BroadcastChannel" in window)) return;
  const ch = new BroadcastChannel("stepup-auth");
  ch.postMessage({ type, from: TAB_ID });
  ch.close();
}

export function broadcastLogout() {
  broadcast("logout");
}
