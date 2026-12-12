import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { TwoFactorForm } from "@/components/forms/AuthForms";
import { AuthShell } from "@/components/site/AuthShell";
import { pendingLoginValid } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { PENDING_COOKIE } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Код за вход", robots: { index: false } };

export default async function TwoFactorPage() {
  const token = (await cookies()).get(PENDING_COOKIE())?.value;
  if (!(await pendingLoginValid(db(), token))) redirect("/vhod?msg=pending");
  return (
    <AuthShell title="Код за вход" intro="Профилът ви е защитен с двуфакторно влизане. Отворете приложението за удостоверяване.">
      <TwoFactorForm />
    </AuthShell>
  );
}
