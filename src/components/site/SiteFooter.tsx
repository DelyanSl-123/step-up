import Link from "next/link";
import { STUDIO } from "@/lib/studio";
import { Logo } from "./Logo";

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="mt-auto rounded-t-[var(--radius-xl)] bg-plum-900 pb-28 text-lavender-100 lg:pb-10">
      <div className="container-x grid gap-10 pt-16 md:grid-cols-[1.3fr_1fr_1fr_1.3fr]">
        <div>
          <Logo size="md" />
          <p className="mt-4 max-w-xs text-sm text-lavender-200">Танци, фитнес и общност на едно място. Ела такъв, какъвто си.</p>
          <ul className="mt-5 flex gap-2" aria-label="Социални мрежи">
            {STUDIO.social.map((s) => (
              <li key={s.label}>
                <a href={s.href} className="grid size-11 place-items-center rounded-full bg-plum-800 text-xs font-bold text-white hover:bg-mint-500 hover:text-plum-900" aria-label={s.label} rel="noopener noreferrer" target="_blank">
                  {s.short}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <FooterCol title="Студио" links={[["/grafik", "График"], ["/sabitiya", "Събития и уъркшопи"], ["/galeriya", "Галерия"]]} />
        <FooterCol title="Клиенти" links={[["/tseni", "Цени и карти"], ["/profil", "Моят профил"], ["/kontakti", "Контакти"]]} />
        <div>
          <h2 className="eyebrow mb-4 font-sans text-mint-300">Контакти</h2>
          <address className="space-y-2 text-sm not-italic">
            <p>{STUDIO.address}</p>
            <p><a className="hover:text-white" href={`tel:${STUDIO.phoneHref}`}>{STUDIO.phone}</a></p>
            <p><a className="hover:text-white" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a></p>
            {STUDIO.hours.map((h) => (
              <p key={h.days}>{h.days}: {h.time}</p>
            ))}
          </address>
        </div>
      </div>
      <div className="container-x mt-12 flex flex-wrap justify-between gap-4 border-t border-white/10 pt-6 text-xs text-lavender-200">
        <p>© {year} Step Up with Plamy</p>
        <p className="flex flex-wrap gap-4">
          <Link href="/poveritelnost" className="hover:text-white">Политика за поверителност</Link>
          <Link href="/obshti-usloviya" className="hover:text-white">Общи условия</Link>
        </p>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="eyebrow mb-4 font-sans text-mint-300">{title}</h2>
      <ul className="space-y-2 text-sm">
        {links.map(([href, label]) => (
          <li key={href}><Link href={href} className="hover:text-white">{label}</Link></li>
        ))}
      </ul>
    </div>
  );
}
