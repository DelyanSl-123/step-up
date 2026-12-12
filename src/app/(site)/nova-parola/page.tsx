import type { Metadata } from "next";
import Link from "next/link";
import { ResetForm } from "@/components/forms/AuthForms";
import { AuthShell } from "@/components/site/AuthShell";
import { resetTokenValid } from "@/lib/auth/service";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Нова парола", robots: { index: false }, referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const valid = await resetTokenValid(db(), token);
  return (
    <AuthShell title="Нова парола" intro={valid ? "Изберете нова парола. След това ще излезете от всички устройства." : undefined}>
      {valid && token ? (
        <ResetForm token={token} />
      ) : (
        <div className="grid gap-4">
          <p role="alert" className="rounded-[var(--radius-sm)] bg-danger-bg p-3 font-medium text-danger">Линкът е невалиден, вече е използван или е изтекъл.</p>
          <Link href="/zabravena-parola" className="btn-primary">Поискай нов линк</Link>
        </div>
      )}
    </AuthShell>
  );
}
