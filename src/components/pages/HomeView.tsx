"use client";
import { useNow } from "@/lib/now";
import Link from "next/link";
import { useMemo } from "react";
import { Hero } from "@/components/home/Hero";
import { Marquee } from "@/components/site/Marquee";
import { SectionHeader } from "@/components/site/SectionHeader";
import { SessionCard } from "@/components/site/SessionCard";
import { Icon } from "@/components/ui/Icon";
import { PhotoTile, type Tone } from "@/components/ui/PhotoTile";
import { Reveal, Tilt } from "@/components/ui/Reveal";
import { useAuth } from "@/lib/auth";
import { mediaUrl, SITE_URL } from "@/lib/config";
import { fmtDate, fmtEur, fmtTime, sofiaDay } from "@/lib/format";
import { useCatalog, useSchedule } from "@/lib/live";
import { STUDIO } from "@/lib/studio";
import type { Catalog } from "@/lib/types";

const BENTO: { title: string; tag?: string; href: string; tone: Tone; label: string; className: string }[] = [
  { title: "Танци", tag: "Хип-хоп · латино · K-pop", href: "/grafik?kategoriya=dance", tone: "purple", label: "Снимка: танцова група в движение", className: "md:col-span-6 md:row-span-2 min-h-[280px] md:min-h-[520px]" },
  { title: "Фитнес", tag: "Пилатес · йога", href: "/grafik?kategoriya=fitness", tone: "green", label: "Снимка: функционална тренировка", className: "md:col-span-6 min-h-[200px]" },
  { title: "Персонални тренировки", href: "/kontakti?tema=personalni", tone: "dark", label: "Снимка: треньор и клиент", className: "md:col-span-6 min-h-[200px]" },
  { title: "Деца", href: "/grafik?kategoriya=kids", tone: "lavender", label: "Снимка: детски танци", className: "md:col-span-4 min-h-[180px]" },
  { title: "Уъркшопи", href: "/sabitiya", tone: "dark", label: "Снимка: събитие / шоу", className: "md:col-span-4 min-h-[180px]" },
  { title: "Наем на зала", href: "/kontakti?tema=naem", tone: "mint", label: "Снимка: празна зала", className: "md:col-span-4 min-h-[180px]" },
];

export function HomeView({ initial }: { initial: Catalog }) {
  const catalog = useCatalog(initial);
  const { status } = useAuth();
  const user = status === "user";
  // The hour is enough precision: the window moves on with the clock without reloading on every render.
  const hour = Math.floor(useNow() / 3_600_000);
  const [from, to] = useMemo(() => [new Date(hour * 3_600_000), new Date((hour + 24 * 7) * 3_600_000)], [hour]);
  const sched = useSchedule(from, to, "class");
  const now = new Date();
  const upcoming = (sched.data ?? []).filter((s) => new Date(s.ends_at).getTime() > now.getTime());
  const events = catalog.events.slice(0, 3);
  const gallery = catalog.gallery.slice(0, 5).map((g) => ({ ...g, url: mediaUrl(g.storage_path) }));
  const instructors = catalog.instructors.map((i) => ({ ...i, photo_url: mediaUrl(i.photo_path) }));
  const plans = catalog.plans;
  const todays = upcoming.filter((s) => sofiaDay(s.starts_at) === sofiaDay(now));
  const cards = (todays.length >= 2 ? todays : upcoming).slice(0, 4);
  const cheapestCard = plans.filter((p) => p.kind !== "single").sort((a, b) => a.price_cents - b.price_cents)[0];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    name: STUDIO.name,
    url: `${SITE_URL}/`,
    address: { "@type": "PostalAddress", streetAddress: STUDIO.address, addressLocality: STUDIO.city, addressCountry: "BG" },
    telephone: STUDIO.phone,
    email: STUDIO.email,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <Hero />
      <div className="-mt-10 md:-mt-12">
        <Marquee />
      </div>

      <section aria-labelledby="today-title" className="container-x py-16 md:py-24">
        <SectionHeader id="today-title" title={todays.length >= 2 ? "Днес в студиото" : "Скоро в студиото"} href="/grafik" linkLabel="Целият график" />
        {cards.length ? (
          <ul className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-2 md:mx-0 md:grid md:grid-cols-4 md:gap-6 md:overflow-visible md:px-0">
            {cards.map((s, i) => (
              <li key={s.id} className="w-[72%] shrink-0 snap-start sm:w-[45%] md:w-auto">
                <Reveal delay={i * 0.06}>
                  <SessionCard s={s} showDay={todays.length < 2} />
                </Reveal>
              </li>
            ))}
          </ul>
        ) : sched.loading && !sched.data ? (
          <p className="card text-muted" role="status">Зареждане на графика…</p>
        ) : (
          <p className="card text-muted">Графикът за следващите дни се подготвя. Обадете ни се на {STUDIO.phone}.</p>
        )}
      </section>

      <section aria-labelledby="what-title" className="container-x pb-16 md:pb-24">
        <SectionHeader id="what-title" title="Какво правим" />
        <ul className="grid gap-4 md:grid-cols-12 md:gap-5">
          {BENTO.map((b, i) => (
            <li key={b.title} className={b.className}>
              <Reveal delay={i * 0.05} className="h-full">
                <Link href={b.href} className="group relative block h-full overflow-hidden rounded-[var(--radius-md)] shadow-card">
                  <PhotoTile tone={b.tone} label={b.label} className="absolute inset-0 transition duration-500 group-hover:scale-105" />
                  <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-plum-900/85 to-transparent" />
                  <span className="absolute inset-x-5 bottom-5 flex items-end justify-between gap-3">
                    <span>
                      {b.tag && <span className="chip mb-2 bg-plum-900 text-mint-300">{b.tag}</span>}
                      <span className="block font-display text-2xl font-bold text-white md:text-[28px]">{b.title}</span>
                    </span>
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-mint-500 text-plum-900 transition group-hover:rotate-45">
                      <Icon name="arrowUpRight" size={20} />
                    </span>
                  </span>
                </Link>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="motion-title" className="rounded-[var(--radius-xl)] bg-plum-900 py-16 text-white md:py-24">
        <div className="container-x">
          <SectionHeader id="motion-title" title="Виж ни в движение" href="/galeriya" linkLabel="Цялата галерия" light />
          <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
            <Reveal>
              <Link href="/galeriya#video" className="group relative block">
                <PhotoTile tone="green" showLabel={false} src={gallery[0]?.kind === "image" ? gallery[0].url : null} alt={gallery[0]?.alt} className="aspect-[4/3] rounded-[var(--radius-lg)]">
                  <span className="absolute inset-0 grid place-items-center">
                    <span className="grid size-20 place-items-center rounded-full bg-white text-plum-900 shadow-pop transition group-hover:scale-110">
                      <Icon name="play" size={28} />
                    </span>
                  </span>
                  <span className="sr-only">Гледай видео от студиото</span>
                </PhotoTile>
              </Link>
            </Reveal>
            <ul className="grid grid-cols-2 gap-5 py-2">
              {[0, 1, 2, 3].map((i) => {
                const g = gallery[i + 1];
                const tones: Tone[] = ["green", "lavender", "purple", "mint"];
                return (
                  <li key={i}>
                    <Tilt rotate={i % 2 ? 4 : -4}>
                      <PhotoTile tone={tones[i]} label="Снимка" src={g?.kind === "image" ? g.url : null} alt={g?.alt} sizes="25vw" className="aspect-square rounded-[var(--radius-md)] border-[5px] border-white shadow-pop" />
                    </Tilt>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="mt-8 font-display text-xl font-bold text-mint-300 md:text-2xl">#stepupwithplamy</p>
        </div>
      </section>

      {events.length > 0 && (
        <section aria-labelledby="events-title" className="container-x py-16 md:py-24">
          <SectionHeader id="events-title" eyebrow="Не изпускай" title="Предстоящи събития" href="/sabitiya" linkLabel="Всички събития" />
          <ul className="grid gap-5 md:grid-cols-3">
            {events.map((e, i) => (
              <li key={e.id}>
                <Reveal delay={i * 0.06}>
                  <Link href={`/sabitiya#${e.slug}`} className="group block overflow-hidden rounded-[var(--radius-md)] bg-white shadow-card">
                    <PhotoTile tone={(["purple", "green", "lavender"] as const)[i % 3]} label={`Снимка: ${e.title}`} src={mediaUrl(e.image_path)} alt={e.title} className="aspect-[16/10] transition duration-500 group-hover:scale-[1.03]" />
                    <div className="p-5">
                      {e.starts_at && <p className="text-sm font-semibold text-mint-800 first-letter:uppercase">{fmtDate(e.starts_at)} · {fmtTime(e.starts_at)}</p>}
                      <h3 className="mt-1 text-xl font-bold">{e.title}</h3>
                      <p className="mt-2 text-sm text-muted">{e.price_cents ? fmtEur(e.price_cents) : "Вход свободен"}</p>
                    </div>
                  </Link>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>
      )}

      {instructors.length > 0 && (
        <section aria-labelledby="team-title" className={`container-x ${events.length ? "pb-16 md:pb-24" : "py-16 md:py-24"}`}>
          <SectionHeader id="team-title" title="Инструкторите" />
          <ul tabIndex={0} aria-label="Инструкторите – плъзнете настрани" className="-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pb-2 md:mx-0 md:grid md:grid-cols-4 md:gap-6 md:px-0">
            {instructors.slice(0, 4).map((p, i) => (
              <li key={p.id} className="w-[62%] shrink-0 snap-start sm:w-[40%] md:w-auto">
                <Reveal delay={i * 0.06}>
                  <PhotoTile tone={(["purple", "green", "lavender", "dark"] as const)[i % 4]} label="Портрет" src={p.photo_url} alt={`${p.name}, инструктор`} className="aspect-[4/5] rounded-[var(--radius-md)] shadow-card">
                    <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-plum-900/85 to-transparent" />
                    <span className="absolute inset-x-4 bottom-4">
                      {p.styles[0] && <span className="chip mb-2 bg-plum-900 text-mint-300">{p.styles[0]}</span>}
                      <span className="block font-display text-2xl font-bold text-white">{p.name}</span>
                    </span>
                  </PhotoTile>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="cta-title" className="container-x pb-20">
        <Reveal>
          <div className="relative flex flex-col items-start justify-between gap-6 overflow-hidden rounded-[var(--radius-lg)] bg-mint-500 p-8 md:flex-row md:items-center md:p-12">
            <div aria-hidden="true" className="absolute -right-10 -bottom-20 size-64 rounded-full bg-mint-300/60" />
            <h2 id="cta-title" className="relative max-w-xl text-[32px] font-bold text-plum-900 md:text-[44px]">Първият клас е безплатен!</h2>
            <div className="relative flex items-center gap-5">
              {cheapestCard && (
                <p className="text-plum-900">
                  <span className="block text-sm font-semibold">Карти от</span>
                  <span className="font-display text-3xl font-bold">{fmtEur(cheapestCard.price_cents)}</span>
                </p>
              )}
              <Link href={user ? "/grafik/" : "/registratsiya/"} className="btn-dark">
                Запиши ме <Icon name="arrow" size={18} />
              </Link>
            </div>
          </div>
        </Reveal>
      </section>
    </>
  );
}
