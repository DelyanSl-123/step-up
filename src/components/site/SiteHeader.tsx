"use client";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { NAV } from "@/lib/studio";
import { Logo } from "./Logo";
import { MobileMenu, NavLinks } from "./NavClient";

export function SiteHeader() {
  const { status, profile, isAdmin } = useAuth();
  const account = status === "user" && profile ? { name: profile.full_name.split(" ")[0], admin: profile.role === "admin" } : null;
  return (
    <header className="relative z-30">
      <div className="container-x flex items-center justify-between gap-4 py-4 md:py-6">
        <Logo size="md" />
        <nav aria-label="Основна навигация" className="hidden lg:block">
          <NavLinks items={NAV} />
        </nav>
        <div className="hidden min-h-11 items-center gap-3 lg:flex">
          {status === "loading" ? null : account ? (
            <>
              {account.admin && (
                <Link href="/admin/" className="btn-light btn-sm">
                  Админ{isAdmin ? "" : " 🔒"}
                </Link>
              )}
              <Link href="/profil/" className="btn-primary btn-sm">
                {account.name}, профил
              </Link>
            </>
          ) : (
            <>
              <Link href="/vhod/" className="btn-light btn-sm">
                Вход
              </Link>
              <Link href="/registratsiya/" className="btn-primary btn-sm">
                Запиши се
              </Link>
            </>
          )}
        </div>
        <MobileMenu items={NAV} account={account} />
      </div>
    </header>
  );
}
