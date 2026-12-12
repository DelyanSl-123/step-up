"use client";
import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isConfigured, sitePath } from "./config";
import { rpc, supabase } from "./supabase";
import type { Profile } from "./types";

/** 30 minutes without clicks or typing, or 8 hours in total, signs you out (the database also ends idle sessions). */
export const IDLE_MS = 30 * 60_000;
export const MAX_MS = 8 * 3_600_000;
export const WARN_MS = 2 * 60_000;
const LAST_ACTIVE = "stepup-last-active";
const SIGNED_IN_AT = "stepup-signed-in-at";

export type AuthStatus = "loading" | "off" | "guest" | "user";

export interface AuthState {
  status: AuthStatus;
  session: Session | null;
  profile: Profile | null;
  /** aal1 = password only, aal2 = password + authenticator code. */
  aal: "aal1" | "aal2" | null;
  /** The account has an authenticator, but this session has not entered a code yet. */
  needsCode: boolean;
  hasFactor: boolean;
  isAdmin: boolean;
  refresh: () => Promise<void>;
  signOut: (reason?: "logout" | "expired") => Promise<void>;
  /** Milliseconds left before the idle sign-out (null when signed out). */
  idleLeft: () => number | null;
  touch: () => void;
}

const Ctx = createContext<AuthState | null>(null);

function now() {
  return Date.now();
}
function readNum(key: string): number | null {
  const v = Number(window.localStorage.getItem(key));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isConfigured ? "loading" : "off");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [aal, setAal] = useState<"aal1" | "aal2" | null>(null);
  const [nextAal, setNextAal] = useState<"aal1" | "aal2" | null>(null);
  const loadSeq = useRef(0);

  const load = useCallback(async (s: Session | null) => {
    const seq = ++loadSeq.current;
    if (!s) {
      setSession(null);
      setProfile(null);
      setAal(null);
      setNextAal(null);
      setStatus("guest");
      return;
    }
    setSession(s);
    try {
      const [{ data: level }, me] = await Promise.all([
        supabase().auth.mfa.getAuthenticatorAssuranceLevel(),
        rpc<Profile | null>("me"),
      ]);
      if (seq !== loadSeq.current) return;
      setAal((level?.currentLevel as "aal1" | "aal2" | null) ?? "aal1");
      setNextAal((level?.nextLevel as "aal1" | "aal2" | null) ?? "aal1");
      setProfile(me);
      setStatus(me ? "user" : "guest");
    } catch {
      if (seq !== loadSeq.current) return;
      setStatus("guest");
    }
  }, []);

  const signOut = useCallback(async (reason: "logout" | "expired" = "logout") => {
    window.localStorage.removeItem(LAST_ACTIVE);
    window.localStorage.removeItem(SIGNED_IN_AT);
    try {
      await supabase().auth.signOut({ scope: "local" });
    } catch {
      /* already gone */
    }
    if (reason === "expired") {
      const next = window.location.pathname.slice(sitePath("").length) + window.location.search;
      window.location.assign(sitePath(`/vhod/?expired=1&next=${encodeURIComponent(next || "/")}`));
    }
  }, []);

  const touch = useCallback(() => {
    window.localStorage.setItem(LAST_ACTIVE, String(now()));
  }, []);

  const idleLeft = useCallback((): number | null => {
    if (!session) return null;
    const last = readNum(LAST_ACTIVE) ?? now();
    const started = readNum(SIGNED_IN_AT) ?? now();
    return Math.min(last + IDLE_MS, started + MAX_MS) - now();
  }, [session]);

  useEffect(() => {
    if (!isConfigured) return;
    const sb = supabase();
    // A session kept from an earlier visit that has been idle too long is not reused.
    void sb.auth.getSession().then(({ data }) => {
      const s = data.session;
      if (s) {
        const last = readNum(LAST_ACTIVE);
        const started = readNum(SIGNED_IN_AT);
        if (!last || now() - last > IDLE_MS || (started && now() - started > MAX_MS)) {
          void signOut();
          void load(null);
          return;
        }
      }
      void load(s);
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_IN" && !readNum(SIGNED_IN_AT)) {
        window.localStorage.setItem(SIGNED_IN_AT, String(now()));
        window.localStorage.setItem(LAST_ACTIVE, String(now()));
      }
      if (event === "SIGNED_OUT") {
        window.localStorage.removeItem(SIGNED_IN_AT);
      }
      // Re-load the profile and 2FA level; never call Supabase inside this callback directly.
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED" || event === "MFA_CHALLENGE_VERIFIED") {
        setTimeout(() => void load(s), 0);
      } else if (event === "TOKEN_REFRESHED") {
        setSession(s);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [load, signOut]);

  // Activity tracking and the idle check.
  useEffect(() => {
    if (!session) return;
    let lastWrite = 0;
    const onActivity = () => {
      if (now() - lastWrite > 15_000) {
        lastWrite = now();
        touch();
      }
    };
    if (!readNum(LAST_ACTIVE)) touch();
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const check = () => {
      const left = idleLeft();
      if (left !== null && left <= 0) void signOut("expired");
    };
    const id = window.setInterval(check, 15_000);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session, touch, idleLeft, signOut]);

  const value = useMemo<AuthState>(() => {
    const hasFactor = nextAal === "aal2";
    return {
      status,
      session,
      profile,
      aal,
      needsCode: hasFactor && aal !== "aal2",
      hasFactor,
      isAdmin: profile?.role === "admin" && aal === "aal2",
      // Reads the session again from Supabase (it may have changed a moment ago: login, 2FA).
      refresh: async () => {
        const { data } = await supabase().auth.getSession();
        await load(data.session);
      },
      signOut,
      idleLeft,
      touch,
    };
  }, [status, session, profile, aal, nextAal, load, signOut, idleLeft, touch]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
