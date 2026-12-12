import type { Metadata } from "next";
import Link from "next/link";
import { LogoutButton } from "@/components/account/LogoutButton";
import { SessionWarning } from "@/components/account/SessionWarning";
import { AdminNav } from "@/components/admin/AdminNav";
import { Logo } from "@/components/site/Logo";
import { Toaster } from "@/components/ui/Toaster";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "Админ", template: "%s · Админ · Step Up" }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireAdmin();
  const [c] = await db()<{ req: number; msgs: number }[]>`
    select (select count(*)::int from app.memberships where status = 'requested') as req,
           (select count(*)::int from app.contact_messages where handled_at is null) as msgs`;
  return (
    <div className="min-h-dvh bg-paper">
      <SessionWarning />
      <header className="bg-lavender-400">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-5 py-3 md:px-8">
          <div className="flex items-center gap-4">
            <Logo size="sm" href="/admin" />
            <span className="chip bg-plum-900 text-white">Админ</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-sm font-semibold text-plum-900 md:inline">{user.full_name}</span>
            <Link href="/" className="btn-light btn-sm">Към сайта</Link>
            <LogoutButton className="btn-dark btn-sm" />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-5 py-6 md:px-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:py-10">
        <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <AdminNav badges={{ "/admin/karti": c.req, "/admin/saobshteniya": c.msgs }} />
        </aside>
        <main id="main" className="min-w-0">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}
