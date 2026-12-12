import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/AuthForms";
import { AuthShell } from "@/components/site/AuthShell";
import { captchaRequiredFor, safeNextPath } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { clientIp, currentUser } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Вход", robots: { index: false } };

const MESSAGES: Record<string, string> = {
  logout: "Излязохте от профила си.",
  reset: "Паролата е сменена. Влезте с новата парола.",
  pending: "Времето за въвеждане на код изтече. Влезте отново.",
  codes: "Твърде много грешни кодове. Влезте отново с имейл и парола.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string; msg?: string }> }) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  if (await currentUser()) redirect(next ?? "/profil");
  const c = env();
  // After repeated failures from this network, show the CAPTCHA straight away.
  const captchaNow = await captchaRequiredFor(db(), "", await clientIp());
  const notice = sp.expired ? "Сесията изтече след 30 минути неактивност. Влезте отново." : sp.msg ? MESSAGES[sp.msg] : null;
  return (
    <AuthShell title="Вход" intro={<>Нямате профил? <Link href={`/registratsiya${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-plum-800 underline">Регистрирайте се</Link> – отнема минута.</>}>
      {notice && <p role="status" className="mb-5 rounded-[var(--radius-sm)] bg-lavender-100 p-3 font-medium text-plum-900">{notice}</p>}
      <LoginForm captcha={{ siteKey: c.turnstileSiteKey, fake: c.turnstileFake && !c.production }} next={next} captchaNow={captchaNow} />
    </AuthShell>
  );
}
