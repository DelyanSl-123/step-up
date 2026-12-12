"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { GuestOnly, Loading, NotConfigured } from "@/components/account/Guards";
import { AuthShell } from "@/components/site/AuthShell";
import { useAuth } from "@/lib/auth";
import { safeNext } from "@/lib/actions/util";
import { supabase } from "@/lib/supabase";
import { ForgotForm, LoginForm, RegisterForm, ResetForm, TwoFactorForm } from "./AuthForms";

const MESSAGES: Record<string, string> = {
  logout: "Излязохте от профила си.",
  reset: "Паролата е сменена. Влезте с новата парола.",
};

function Notice({ text }: { text: string | null }) {
  if (!text) return null;
  return <p role="status" className="mb-5 rounded-[var(--radius-sm)] bg-lavender-100 p-3 font-medium text-plum-900">{text}</p>;
}

export function LoginView() {
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const msg = sp.get("msg");
  const notice = sp.get("expired")
    ? "Сесията изтече след 30 минути неактивност. Влезте отново."
    : sp.get("confirmed")
      ? "Имейлът е потвърден. Влезте с паролата си."
      : msg
        ? MESSAGES[msg] ?? null
        : null;
  return (
    <GuestOnly next={next ?? "/profil/"}>
      <AuthShell title="Вход" intro={<>Нямате профил? <Link href={`/registratsiya/${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-plum-800 underline">Регистрирайте се</Link> – отнема минута.</>}>
        <Notice text={notice} />
        <LoginForm next={next} />
      </AuthShell>
    </GuestOnly>
  );
}

export function RegisterView() {
  const next = safeNext(useSearchParams().get("next"));
  return (
    <GuestOnly next={next ?? "/profil/"}>
      <AuthShell title="Регистрация" intro={<>Вече имате профил? <Link href="/vhod/" className="font-semibold text-plum-800 underline">Вход</Link></>} aside={<>Първият клас<br /><span className="text-mint-300">е безплатен!</span></>}>
        <RegisterForm next={next} />
      </AuthShell>
    </GuestOnly>
  );
}

export function CodeView() {
  const auth = useAuth();
  const next = safeNext(useSearchParams().get("next"));
  if (auth.status === "off") return <NotConfigured />;
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "guest") {
    return (
      <AuthShell title="Код за вход">
        <Notice text="Времето за въвеждане на код изтече. Влезте отново." />
        <Link href="/vhod/" className="btn-primary">Към входа</Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Код за вход" intro="Профилът ви е защитен с двуфакторно влизане. Отворете приложението за удостоверяване.">
      <TwoFactorForm next={next} />
    </AuthShell>
  );
}

export function ForgotView() {
  return (
    <AuthShell title="Забравена парола" intro="Въведете имейла си и ще ви изпратим линк за нова парола.">
      <ForgotForm />
    </AuthShell>
  );
}

/**
 * The link in the e-mail opens this page with a one-time code; the Supabase client
 * exchanges it for a short session (PASSWORD_RECOVERY) that may set a new password.
 */
export function ResetView() {
  const auth = useAuth();
  const [recovery, setRecovery] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  useEffect(() => {
    if (auth.status === "off") return;
    const params = new URLSearchParams(window.location.search + window.location.hash.replace(/^#/, "&"));
    if (params.get("error_description") || params.get("error")) queueMicrotask(() => setLinkError("Линкът е невалиден, вече е използван или е изтекъл."));
    const { data } = supabase().auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, [auth.status]);
  if (auth.status === "off") return <NotConfigured />;
  if (auth.status === "loading") return <Loading />;
  const can = !linkError && auth.status === "user";
  if (can && auth.needsCode) {
    return (
      <AuthShell title="Нова парола" intro="Профилът ви е защитен с двуфакторно влизане. Първо въведете код от приложението.">
        <TwoFactorForm next="/nova-parola/" />
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Нова парола" intro={can ? "Изберете нова парола. След това ще излезете от всички други устройства." : undefined}>
      {can ? (
        <>
          {!recovery && <Notice text="Влезли сте. Можете да смените паролата си и от „Профил → Сигурност“." />}
          <ResetForm />
        </>
      ) : (
        <div className="grid gap-4">
          <p role="alert" className="rounded-[var(--radius-sm)] bg-danger-bg p-3 font-medium text-danger">{linkError ?? "Линкът е невалиден, вече е използван или е изтекъл."}</p>
          <Link href="/zabravena-parola/" className="btn-primary">Поискай нов линк</Link>
        </div>
      )}
    </AuthShell>
  );
}
