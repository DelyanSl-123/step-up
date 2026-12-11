import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/site/AutoRefresh";
import { PageHero } from "@/components/site/PageHero";
import { BookControl, spotsText } from "@/components/site/SessionCard";
import { Icon } from "@/components/ui/Icon";
import { listSessions, isUuid } from "@/lib/booking/service";
import { listInstructors } from "@/lib/catalog";
import { db } from "@/lib/db";
import { addDays, CATEGORY_LABEL, fmtDate, fmtDayNum, fmtDayShort, fmtTime, isIsoDay, LEVEL_LABEL, sofiaDay, weekStart } from "@/lib/format";
import { currentUser } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "График",
  description: "Седмичен график на класовете по танци, фитнес и йога. Виж свободните места и запази час онлайн.",
  alternates: { canonical: "/grafik" },
};

const CATS = [["", "Всички"], ["dance", "Танци"], ["fitness", "Фитнес"], ["wellness", "Йога и стречинг"], ["kids", "Деца"], ["events", "Събития"]] as const;

type Search = Promise<{ sedmitsa?: string; kategoriya?: string; instruktor?: string }>;

export default async function SchedulePage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const today = sofiaDay(new Date());
  const thisWeek = weekStart(today);
  const week = isIsoDay(sp.sedmitsa) ? weekStart(sp.sedmitsa) : thisWeek;
  const category = CATS.some(([k]) => k && k === sp.kategoriya) ? sp.kategoriya! : null;
  const instructorId = isUuid(sp.instruktor) ? sp.instruktor : null;

  const sql = db();
  const user = await currentUser();
  const [from] = await sql<{ t: Date }[]>`select (${week}::date::timestamp at time zone 'Europe/Sofia') as t`;
  const [to] = await sql<{ t: Date }[]>`select (${addDays(week, 7)}::date::timestamp at time zone 'Europe/Sofia') as t`;
  const [sessions, instructors] = await Promise.all([
    listSessions(sql, { from: from.t, to: to.t, category, instructorId, userId: user?.id }),
    listInstructors(sql),
  ]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const byDay = new Map(days.map((d) => [d, sessions.filter((s) => sofiaDay(s.starts_at) === d)]));
  const qs = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { sedmitsa: week === thisWeek ? null : week, kategoriya: category, instruktor: instructorId, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/grafik?${s}` : "/grafik";
  };
  const back = qs({});
  const label = `${fmtShortRange(days[0], days[6])}`;

  return (
    <>
      <AutoRefresh />
      <PageHero eyebrow="Свободните места се обновяват на живо" title="График" intro="Избери час, запиши се с един клик. Ако класът е пълен, влез в списъка на чакащи – ще те запишем автоматично, ако се освободи място." />

      <div className="container-x -mt-8 relative z-10">
        <div className="card flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between md:p-5">
          <nav aria-label="Седмица" className="flex items-center gap-2">
            <Link href={qs({ sedmitsa: addDays(week, -7) })} className="btn-ghost btn-sm" aria-label="Предишна седмица" rel="nofollow">
              <Icon name="arrow" size={16} className="rotate-180" />
            </Link>
            <p className="min-w-44 text-center font-display font-bold text-plum-900" aria-live="polite">{label}</p>
            <Link href={qs({ sedmitsa: addDays(week, 7) })} className="btn-ghost btn-sm" aria-label="Следваща седмица" rel="nofollow">
              <Icon name="arrow" size={16} />
            </Link>
            {week !== thisWeek && <Link href={qs({ sedmitsa: null })} className="btn-outline btn-sm ml-1">Днес</Link>}
          </nav>
          <form method="get" action="/grafik" className="flex flex-wrap items-end gap-3">
            {week !== thisWeek && <input type="hidden" name="sedmitsa" value={week} />}
            {category && <input type="hidden" name="kategoriya" value={category} />}
            <label className="text-sm">
              <span className="field-label">Инструктор</span>
              <select name="instruktor" defaultValue={instructorId ?? ""} className="field-input min-h-11 py-2">
                <option value="">Всички</option>
                {instructors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
            <button className="btn-dark btn-sm min-h-11">Покажи</button>
          </form>
        </div>

        <nav aria-label="Категории" className="mt-5 -mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
          <ul className="flex gap-2">
            {CATS.map(([k, l]) => {
              const active = (k || null) === category;
              return (
                <li key={k}>
                  <Link href={qs({ kategoriya: k || null })} aria-current={active ? "true" : undefined} className={`chip whitespace-nowrap py-2.5 text-[13px] ${active ? "bg-plum-800 text-white" : "bg-lavender-100 text-plum-800 hover:bg-lavender-200"}`}>
                    {l}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <nav aria-label="Дни" className="mt-5 -mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
          <ul className="flex gap-2 md:grid md:grid-cols-7">
            {days.map((d) => {
              const n = byDay.get(d)?.length ?? 0;
              const isToday = d === today;
              return (
                <li key={d}>
                  <a href={`#den-${d}`} className={`flex min-w-16 flex-col items-center rounded-[var(--radius-sm)] px-3 py-2.5 transition ${isToday ? "bg-mint-500 text-plum-900" : "bg-white text-plum-900 hover:bg-lavender-100"} ${n ? "" : "!bg-lavender-50 !text-muted"}`}>
                    <span className="text-xs font-bold uppercase">{fmtDayShort(dayDate(d))}</span>
                    <span className="font-display text-xl font-bold">{fmtDayNum(dayDate(d))}</span>
                    <span className="sr-only">{n} часа</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mt-10 space-y-10 pb-20">
          {sessions.length === 0 && (
            <div className="card py-12 text-center">
              <p className="font-display text-xl font-bold text-plum-900">Няма часове по тези филтри.</p>
              <p className="mt-2 text-muted">Опитай друга седмица или <Link className="font-semibold text-plum-800 underline" href="/grafik">изчисти филтрите</Link>.</p>
            </div>
          )}
          {days.map((d) => {
            const list = byDay.get(d) ?? [];
            if (!list.length) return null;
            return (
              <section key={d} id={`den-${d}`} aria-labelledby={`h-${d}`} className="scroll-mt-6">
                <h2 id={`h-${d}`} className="mb-4 text-2xl font-bold first-letter:uppercase">
                  {fmtDate(dayDate(d))} {d === today && <span className="chip ml-2 bg-mint-500 align-middle text-plum-900">Днес</span>}
                </h2>
                <ul className="grid gap-3">
                  {list.map((s) => {
                    const left = Math.max(0, s.capacity - s.confirmed);
                    const pct = Math.min(100, Math.round((s.confirmed / s.capacity) * 100));
                    return (
                      <li key={s.id} className="card grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 p-4 md:grid-cols-[110px_1.6fr_1fr_1.2fr_auto] md:p-5">
                        <p className="font-display text-xl font-bold text-plum-900 md:text-2xl">
                          {fmtTime(s.starts_at)}
                          <span className="block text-xs font-medium text-muted">до {fmtTime(s.ends_at)}</span>
                        </p>
                        <div className="min-w-0">
                          <h3 className="text-lg font-bold">{s.title}</h3>
                          <p className="mt-1 flex flex-wrap gap-1.5">
                            {s.category && <span className="chip bg-lavender-100 text-plum-800">{s.category === "events" ? "Събитие" : CATEGORY_LABEL[s.category]}</span>}
                            {s.level && <span className="chip bg-mint-100 text-mint-900">{LEVEL_LABEL[s.level]}</span>}
                          </p>
                        </div>
                        <p className="col-span-2 text-sm text-muted md:col-span-1">
                          {s.instructor_name && <span className="block font-semibold text-ink">{s.instructor_name}</span>}
                          {s.room_name}
                        </p>
                        <div className="col-span-2 md:col-span-1">
                          <p className={`text-sm font-semibold ${left ? "text-mint-800" : "text-muted"}`}>{spotsText(s)}</p>
                          <div className="mt-1.5 h-2 rounded-full bg-lavender-100" role="img" aria-label={`Заети ${s.confirmed} от ${s.capacity} места`}>
                            <div className={`h-2 rounded-full ${left ? "bg-mint-500" : "bg-plum-800"}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <div className="col-span-2 md:col-span-1 md:justify-self-end">
                          <BookControl s={s} signedIn={!!user} back={back} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** Noon UTC on that day – safe to format in Sofia time. */
function dayDate(d: string) {
  return new Date(`${d}T12:00:00Z`);
}

function fmtShortRange(a: string, b: string) {
  const f = new Intl.DateTimeFormat("bg-BG", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${f.format(dayDate(a))} – ${f.format(dayDate(b))}`;
}
