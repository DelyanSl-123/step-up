"use client";
import type { ReactNode } from "react";
import { AccountNav } from "@/components/account/AccountNav";
import { RequireUser } from "@/components/account/Guards";
import { LogoutButton } from "@/components/account/LogoutButton";
import { SessionWarning } from "@/components/account/SessionWarning";
import { useAuth } from "@/lib/auth";

function Greeting() {
  const { profile } = useAuth();
  const first = profile?.full_name.split(" ")[0] ?? "";
  return <p className="font-display text-[32px] font-bold text-plum-900 md:text-5xl">Здравей{first ? `, ${first}` : ""}!</p>;
}

export function AccountShell({ children }: { children: ReactNode }) {
  return (
    <RequireUser>
      <SessionWarning />
      <section className="rounded-b-[var(--radius-xl)] bg-lavender-400 pb-10">
        <div className="container-x flex flex-wrap items-end justify-between gap-4 pt-4">
          <div>
            <p className="eyebrow text-plum-900">Моят профил</p>
            <Greeting />
          </div>
          <LogoutButton className="btn-light btn-sm" />
        </div>
        <div className="container-x mt-6"><AccountNav /></div>
      </section>
      <div className="container-x py-10 md:py-14">{children}</div>
    </RequireUser>
  );
}
