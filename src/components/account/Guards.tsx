"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";

function Loading({ label = "Зареждане…" }: { label?: string }) {
  return (
    <div className="container-x py-24 text-center" role="status" aria-live="polite">
      <span className="inline-block size-8 animate-spin rounded-full border-4 border-lavender-200 border-t-plum-800" aria-hidden="true" />
      <p className="mt-3 text-muted">{label}</p>
    </div>
  );
}

export function NotConfigured() {
  return (
    <div className="container-x py-20">
      <div className="card mx-auto max-w-xl text-center">
        <h1 className="text-2xl font-bold">Профилите още не са включени</h1>
        <p className="mt-2 text-muted">Сайтът още не е свързан с базата данни. Опитайте по-късно или ни се обадете.</p>
      </div>
    </div>
  );
}

function useNext() {
  const path = usePathname();
  return typeof window === "undefined" ? path : path + window.location.search;
}

/** Signed-in people only; with an authenticator set up, the code must have been entered. */
export function RequireUser({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const router = useRouter();
  const next = useNext();
  useEffect(() => {
    if (auth.status === "guest") router.replace(`/vhod/?next=${encodeURIComponent(next)}`);
    else if (auth.status === "user" && auth.needsCode) router.replace(`/vhod/kod/?next=${encodeURIComponent(next)}`);
  }, [auth.status, auth.needsCode, router, next]);
  if (auth.status === "off") return <NotConfigured />;
  if (auth.status !== "user" || auth.needsCode) return <Loading />;
  return <>{children}</>;
}

/** Admins only, and only after the authenticator code (aal2). */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const router = useRouter();
  const next = useNext();
  const role = auth.profile?.role;
  useEffect(() => {
    if (auth.status === "guest") router.replace(`/vhod/?next=${encodeURIComponent(next)}`);
    else if (auth.status === "user" && role !== "admin") router.replace("/profil/?denied=1");
    else if (auth.status === "user" && !auth.hasFactor) router.replace("/profil/sigurnost/?admin=1");
    else if (auth.status === "user" && auth.needsCode) router.replace(`/vhod/kod/?next=${encodeURIComponent(next)}`);
  }, [auth.status, auth.hasFactor, auth.needsCode, role, router, next]);
  if (auth.status === "off") return <NotConfigured />;
  if (!auth.isAdmin) return <Loading label="Проверка на достъпа…" />;
  return <>{children}</>;
}

/** Pages for signed-out people (login, sign-up): a signed-in visitor is sent on. */
export function GuestOnly({ children, next = "/profil/" }: { children: ReactNode; next?: string }) {
  const auth = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (auth.status === "user" && !auth.needsCode) router.replace(next);
  }, [auth.status, auth.needsCode, router, next]);
  if (auth.status === "off") return <NotConfigured />;
  if (auth.status === "loading") return <Loading />;
  return <>{children}</>;
}

export { Loading };
