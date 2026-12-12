"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "./auth";
import { isConfigured } from "./config";
import { ApiError, rpc } from "./supabase";
import type { Catalog, SessionView } from "./types";

/** Reloads when bookings change (any component), when the tab comes back, and every `everySec`. */
function useReloadTriggers(reload: () => void, everySec?: number) {
  useEffect(() => {
    const on = () => reload();
    window.addEventListener("stepup:changed", on);
    const onVisible = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", onVisible);
    const id = everySec ? window.setInterval(() => document.visibilityState === "visible" && reload(), everySec * 1000) : null;
    return () => {
      window.removeEventListener("stepup:changed", on);
      document.removeEventListener("visibilitychange", onVisible);
      if (id) window.clearInterval(id);
    };
  }, [reload, everySec]);
}

/** The public catalogue: starts with the data from the build, then the latest from the database. */
export function useCatalog(initial: Catalog): Catalog {
  const [data, setData] = useState(initial);
  const reload = useCallback(() => {
    if (!isConfigured) return;
    rpc<Catalog>("catalog").then((c) => setData((d) => ({ ...d, ...c }))).catch(() => undefined);
  }, []);
  useEffect(reload, [reload]);
  useReloadTriggers(reload);
  return data;
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Sessions in [from, to). Free places refresh every 30 seconds while the page is open. */
export function useSchedule(from: Date, to: Date, kind: "all" | "class" | "event" = "all"): Loaded<SessionView[]> {
  const { session, status } = useAuth();
  const userKey = session?.user.id ?? "guest";
  const fromIso = from.toISOString();
  const toIso = to.toISOString();
  return useRpc<SessionView[]>(
    status === "loading" ? null : "schedule",
    { p_from: fromIso, p_to: toIso, p_kind: kind },
    `${userKey}|${fromIso}|${toIso}|${kind}`,
    30,
  );
}

/**
 * Calls a database function and keeps the result. fn = null waits (e.g. until we know
 * who is signed in). `key` decides when to load again.
 */
export function useRpc<T>(fn: string | null, args: Record<string, unknown>, key: string, everySec?: number): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean; key: string | null }>({ data: null, error: null, loading: true, key: null });
  const argsJson = JSON.stringify(args);
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    void (async () => {
      if (!fn) return;
      if (!isConfigured) {
        setState({ data: null, error: "Сайтът още не е свързан с базата данни.", loading: false, key });
        return;
      }
      try {
        const data = await rpc<T>(fn, JSON.parse(argsJson) as Record<string, unknown>);
        if (n === seq.current) setState({ data, error: null, loading: false, key });
      } catch (e) {
        if (n === seq.current) setState((s) => ({ data: s.key === key ? s.data : null, error: e instanceof ApiError ? e.message : "Грешка при зареждане.", loading: false, key }));
      }
    })();
  }, [fn, key, argsJson]);
  useEffect(reload, [reload]);
  useReloadTriggers(reload, everySec);
  return { data: state.key === key ? state.data : null, error: state.key === key ? state.error : null, loading: state.loading || state.key !== key, reload };
}
