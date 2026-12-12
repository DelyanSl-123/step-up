"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "@/components/account/LogoutButton";
import { RequireAdmin } from "@/components/account/Guards";
import { SessionWarning } from "@/components/account/SessionWarning";
import { AdminNav } from "@/components/admin/AdminNav";
import { Logo } from "@/components/site/Logo";
import { Toaster } from "@/components/ui/Toaster";
import { useAuth } from "@/lib/auth";
import { useRpc } from "@/lib/live";

function Frame({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const badges = useRpc<{ requestedCards: number; openMessages: number }>("admin_badges", {}, "badges", 120);
  return (
    <div className="min-h-dvh bg-paper">
      <SessionWarning />
      <header className="bg-lavender-400">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-5 py-3 md:px-8">
          <div className="flex items-center gap-4">
            <Logo size="sm" href="/admin/" />
            <span className="chip bg-plum-900 text-white">Админ</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-sm font-semibold text-plum-900 md:inline">{profile?.full_name}</span>
            <Link href="/" className="btn-light btn-sm">Към сайта</Link>
            <LogoutButton className="btn-dark btn-sm" />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-5 py-6 md:px-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:py-10">
        <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <AdminNav badges={{ "/admin/karti": badges.data?.requestedCards ?? 0, "/admin/saobshteniya": badges.data?.openMessages ?? 0 }} />
        </aside>
        <main id="main" className="min-w-0">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  return <RequireAdmin><Frame>{children}</Frame></RequireAdmin>;
}
