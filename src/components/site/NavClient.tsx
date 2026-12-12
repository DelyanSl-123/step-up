"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/ui/Icon";

type Item = { href: string; label: string };

const norm = (p: string) => p.replace(/\/$/, "") || "/";

export function NavLinks({ items }: { items: Item[] }) {
  const path = norm(usePathname());
  return (
    <ul className="flex items-center gap-1">
      {items.map((i) => {
        const href = norm(i.href);
        const active = path === href || path.startsWith(`${href}/`);
        return (
          <li key={i.href}>
            <Link
              href={i.href}
              aria-current={active ? "page" : undefined}
              className={`rounded-full px-4 py-2 text-[15px] font-semibold transition ${active ? "bg-white text-plum-900" : "text-plum-900 hover:bg-white/50"}`}
            >
              {i.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function MobileMenu({ items, account }: { items: Item[]; account: { name: string; admin: boolean } | null }) {
  const path = usePathname();
  // The menu is open for the path it was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => {
    const next = typeof v === "function" ? v(open) : v;
    setOpenOn(next ? path : null);
  };
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenOn(null);
        button.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={button}
        type="button"
        className="grid size-12 place-items-center rounded-full bg-white text-plum-900 shadow-card"
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? "Затвори менюто" : "Отвори менюто"}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={open ? "close" : "menu"} size={22} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={panel}
            id="mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Меню"
            className="fixed inset-x-3 top-20 z-50 rounded-[var(--radius-lg)] bg-plum-900 p-6 text-white shadow-pop"
            initial={{ opacity: 0, y: -16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ duration: 0.2 }}
          >
            <nav aria-label="Мобилна навигация">
              <ul className="space-y-1">
                {items.map((i) => (
                  <li key={i.href}>
                    <Link href={i.href} className="block rounded-2xl px-4 py-3 font-display text-2xl font-bold hover:bg-white/10" aria-current={path === i.href ? "page" : undefined}>
                      {i.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-6 grid gap-3">
              {account ? (
                <>
                  <Link href="/profil" className="btn-primary">Моят профил</Link>
                  {account.admin && <Link href="/admin" className="btn-light">Админ панел</Link>}
                </>
              ) : (
                <>
                  <Link href="/registratsiya" className="btn-primary">Запиши се</Link>
                  <Link href="/vhod" className="btn-light">Вход</Link>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {open && <div className="fixed inset-0 z-40 bg-plum-900/50" aria-hidden="true" onClick={() => setOpen(false)} />}
    </div>
  );
}
