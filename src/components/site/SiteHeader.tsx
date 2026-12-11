import Link from "next/link";
import { currentUser } from "@/lib/request";
import { NAV } from "@/lib/studio";
import { Logo } from "./Logo";
import { MobileMenu, NavLinks } from "./NavClient";

export async function SiteHeader() {
  const user = await currentUser();
  const account = user ? { name: user.full_name.split(" ")[0], admin: user.role === "admin" } : null;
  return (
    <header className="relative z-30">
      <div className="container-x flex items-center justify-between gap-4 py-4 md:py-6">
        <Logo size="md" />
        <nav aria-label="Основна навигация" className="hidden lg:block">
          <NavLinks items={NAV} />
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          {account ? (
            <>
              {account.admin && (
                <Link href="/admin" className="btn-light btn-sm">
                  Админ
                </Link>
              )}
              <Link href="/profil" className="btn-primary btn-sm">
                {account.name}, профил
              </Link>
            </>
          ) : (
            <>
              <Link href="/vhod" className="btn-light btn-sm">
                Вход
              </Link>
              <Link href="/registratsiya" className="btn-primary btn-sm">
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
