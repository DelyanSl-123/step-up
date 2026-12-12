"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  ["/profil", "Преглед"],
  ["/profil/rezervatsii", "Резервации"],
  ["/profil/karti", "Карти"],
  ["/profil/danni", "Лични данни"],
  ["/profil/sigurnost", "Сигурност"],
] as const;

export function AccountNav() {
  const path = usePathname();
  return (
    <nav aria-label="Профил" className="-mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
      <ul className="flex gap-2">
        {ITEMS.map(([href, label]) => {
          const active = path.replace(/\/$/, "") === href;
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-full px-5 text-sm font-bold whitespace-nowrap transition ${active ? "bg-plum-900 text-white" : "bg-white/70 text-plum-900 hover:bg-white"}`}>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
