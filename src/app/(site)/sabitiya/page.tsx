import type { Metadata } from "next";
import { PageHero } from "@/components/site/PageHero";
import { BookControl, spotsText } from "@/components/site/SessionCard";
import { PhotoTile } from "@/components/ui/PhotoTile";
import { Reveal } from "@/components/ui/Reveal";
import { listSessions } from "@/lib/booking/service";
import { listEvents } from "@/lib/catalog";
import { db } from "@/lib/db";
import { fmtDate, fmtDayNum, fmtEur, fmtTime } from "@/lib/format";
import { currentUser } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Събития и уъркшопи",
  description: "Уъркшопи с гост-хореографи, партита и шоута в Step Up with Plamy. Запази място онлайн.",
  alternates: { canonical: "/sabitiya" },
};

const monthFmt = { format: (d: Date) => new Intl.DateTimeFormat("bg-BG", { month: "long", timeZone: "Europe/Sofia" }).format(d).slice(0, 3) };

export default async function EventsPage() {
  const sql = db();
  const user = await currentUser();
  const events = await listEvents(sql);
  const sessions = await listSessions(sql, { from: new Date(), to: new Date("2999-01-01"), kind: "event", userId: user?.id });
  const byId = new Map(sessions.map((s) => [s.id, s]));

  const jsonLd = events.filter((e) => e.starts_at).map((e) => ({
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.title,
    startDate: e.starts_at,
    endDate: e.ends_at,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: { "@type": "Place", name: "Step Up with Plamy" },
    offers: { "@type": "Offer", price: ((e.price_cents ?? 0) / 100).toFixed(2), priceCurrency: "EUR" },
  }));

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <PageHero eyebrow="Уъркшопи · партита · шоута" title="Събития" intro="Специални дни извън редовния график. Местата са ограничени – запази своето." />
      <div className="container-x py-14 md:py-20">
        {events.length === 0 ? (
          <p className="card py-12 text-center text-lg text-muted">Скоро ще обявим нови събития. Следи ни в Instagram!</p>
        ) : (
          <ul className="grid gap-8">
            {events.map((e, i) => {
              const s = e.session_id ? byId.get(e.session_id) : undefined;
              return (
                <li key={e.id} id={e.slug} className="scroll-mt-8">
                  <Reveal>
                    <article className="grid overflow-hidden rounded-[var(--radius-lg)] bg-white shadow-card md:grid-cols-[1.1fr_1fr]">
                      <PhotoTile tone={(["purple", "green", "lavender"] as const)[i % 3]} label={`Снимка: ${e.title}`} src={e.image_url} alt={e.title} className="min-h-64 md:min-h-[380px]">
                        {e.starts_at && (
                          <span className="absolute top-5 left-5 grid size-20 place-items-center rounded-[var(--radius-md)] bg-white text-center text-plum-900 shadow-card">
                            <span className="font-display text-3xl leading-none font-bold">{fmtDayNum(e.starts_at)}</span>
                            <span className="-mt-3 text-xs font-bold uppercase">{monthFmt.format(new Date(e.starts_at))}</span>
                          </span>
                        )}
                      </PhotoTile>
                      <div className="flex flex-col gap-4 p-6 md:p-10">
                        {e.starts_at && <p className="font-semibold text-mint-800 first-letter:uppercase">{fmtDate(e.starts_at)} · {fmtTime(e.starts_at)}–{fmtTime(e.ends_at!)}</p>}
                        <h2 className="text-[28px] font-bold md:text-4xl">{e.title}</h2>
                        <p className="text-lg text-muted">{e.description}</p>
                        <dl className="grid grid-cols-2 gap-4 text-sm">
                          <div><dt className="text-muted">Цена</dt><dd className="font-display text-xl font-bold text-plum-900">{e.price_cents ? fmtEur(e.price_cents) : "Вход свободен"}</dd></div>
                          <div><dt className="text-muted">Места</dt><dd className="font-semibold">{s ? spotsText(s) : "—"}</dd></div>
                          {e.room_name && <div><dt className="text-muted">Зала</dt><dd className="font-semibold">{e.room_name}</dd></div>}
                          {e.instructor_name && <div><dt className="text-muted">Води</dt><dd className="font-semibold">{e.instructor_name}</dd></div>}
                        </dl>
                        <div className="mt-auto pt-2">{s && <BookControl s={s} signedIn={!!user} back="/sabitiya" />}</div>
                        {e.price_cents ? <p className="text-xs text-muted">Плащането е на място в студиото.</p> : null}
                      </div>
                    </article>
                  </Reveal>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
