import type { Metadata } from "next";
import { ForgotForm } from "@/components/forms/AuthForms";
import { AuthShell } from "@/components/site/AuthShell";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Забравена парола", robots: { index: false } };

export default function ForgotPage() {
  const c = env();
  return (
    <AuthShell title="Забравена парола" intro="Въведете имейла си и ще ви изпратим линк за нова парола.">
      <ForgotForm captcha={{ siteKey: c.turnstileSiteKey, fake: c.turnstileFake && !c.production }} />
    </AuthShell>
  );
}
