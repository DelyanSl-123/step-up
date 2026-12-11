import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/forms/AuthForms";
import { AuthShell } from "@/components/site/AuthShell";
import { safeNextPath } from "@/lib/auth/service";
import { env } from "@/lib/env";
import { currentUser } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Регистрация", robots: { index: false } };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if (await currentUser()) redirect(next ?? "/profil");
  const c = env();
  return (
    <AuthShell title="Регистрация" intro={<>Вече имате профил? <Link href="/vhod" className="font-semibold text-plum-800 underline">Вход</Link></>} aside={<>Първият клас<br /><span className="text-mint-300">е безплатен!</span></>}>
      <RegisterForm captcha={{ siteKey: c.turnstileSiteKey, fake: c.turnstileFake && !c.production }} next={next} />
    </AuthShell>
  );
}
