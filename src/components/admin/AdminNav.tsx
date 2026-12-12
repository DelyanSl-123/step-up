"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export const ADMIN_NAV = [
  ["/admin", "Табло"],
  ["/admin/grafik", "График"],
  ["/admin/rezervatsii", "Резервации"],
  ["/admin/karti", "Карти и цени"],
  ["/admin/klienti", "Клиенти"],
  ["/admin/klasove", "Класове"],
  ["/admin/sabitiya", "Събития"],
  ["/admin/instruktori", "Инструктори"],
  ["/admin/zali", "Зали"],
  ["/admin/galeriya", "Галерия"],
  ["/admin/saobshteniya", "Съобщения"],
  ["/admin/otcheti", "Отчети"],
  ["/admin/zhurnal", "Журнал"],
] as const;

export function AdminNav({ badges }: { badges: Record<string, number> }) {
  const path = usePathname().replace(/\/$/, "") || "/";
  return (
    <nav aria-label="Админ меню" className="-mx-5 overflow-x-auto px-5 lg:mx-0 lg:overflow-visible lg:px-0">
      <ul className="flex gap-1.5 lg:flex-col">
        {ADMIN_NAV.map(([href, label]) => {
          const active = href === "/admin" ? path === href : path.startsWith(href);
          const badge = badges[href];
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center justify-between gap-3 rounded-full px-4 text-sm font-bold whitespace-nowrap transition lg:rounded-[var(--radius-sm)] ${active ? "bg-plum-900 text-white" : "text-plum-900 hover:bg-lavender-100"}`}
              >
                {label}
                {badge ? <span className="rounded-full bg-mint-500 px-2 py-0.5 text-xs text-plum-900" aria-label={`${badge} нови`}>{badge}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
