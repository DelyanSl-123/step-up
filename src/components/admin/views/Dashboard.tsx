"use client";
import Link from "next/link";
import { AdminHead, Empty, Stat } from "@/components/admin/ui";
import { Load } from "@/components/admin/data";
import { fmtDate, fmtShortDate, fmtTime } from "@/lib/format";
import { useRpc } from "@/lib/live";

interface Dash {
  todaySessions: { id: string; title: string; starts_at: string; room_name: string; instructor_name: string | null; capacity: number; status: string; confirmed: number; waitlisted: number }[];
  bookingsWeek: number;
  bookingsPrevWeek: number;
  fillRateWeek: number | null;
  requestedCards: number;
  activeCards: number;
  newCustomersMonth: number;
  openMessages: number;
  nextEvents: { id: string; title: string; starts_at: string; capacity: number; confirmed: number }[];
}

export function DashboardView() {
  const r = useRpc<Dash>("admin_dashboard", {}, "dash", 60);
  return (
    <>
      <AdminHead title="Табло" intro={<span className="first-letter:uppercase">{fmtDate(new Date())}</span>} actions={<Link href="/admin/grafik/#nov" className="btn-primary btn-sm">＋ Нов час</Link>} />
      <Load state={r}>
        {(d) => {
          const trend = d.bookingsPrevWeek ? Math.round(((d.bookingsWeek - d.bookingsPrevWeek) / d.bookingsPrevWeek) * 100) : null;
          return (
            <>
              <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                <Stat tone="plum" label="Резервации за 7 дни" value={d.bookingsWeek} note={trend == null ? "няма данни за предходна седмица" : `${trend >= 0 ? "+" : ""}${trend}% спрямо предходните 7 дни`} href="/admin/rezervatsii/" />
                <Stat tone="mint" label="Запълненост (7 дни)" value={d.fillRateWeek == null ? "–" : `${Math.round(d.fillRateWeek * 100)}%`} note="заети от всички места" href="/admin/otcheti/" />
                <Stat tone={d.requestedCards ? "lavender" : "white"} label="Заявени карти" value={d.requestedCards} note={`${d.activeCards} активни`} href="/admin/karti/" />
                <Stat label="Нови съобщения" value={d.openMessages} note={`${d.newCustomersMonth} нови клиенти за 30 дни`} href="/admin/saobshteniya/" />
              </div>

              <section aria-labelledby="today" className="mt-10">
                <h2 id="today" className="mb-4 text-2xl font-bold">Днес</h2>
                {d.todaySessions.length === 0 ? <Empty>Днес няма часове в графика.</Empty> : (
                  <ul className="grid gap-3">
                    {d.todaySessions.map((s) => {
                      const pct = Math.min(100, Math.round((s.confirmed / s.capacity) * 100));
                      return (
                        <li key={s.id}>
                          <Link href={`/admin/grafik/chas/?id=${s.id}`} className="card flex flex-wrap items-center gap-x-6 gap-y-2 transition hover:shadow-pop">
                            <span className="w-24 font-display text-2xl font-bold">{fmtTime(s.starts_at)}</span>
                            <span className="min-w-40 flex-1">
                              <span className={`block font-bold ${s.status === "cancelled" ? "text-muted line-through" : "text-plum-900"}`}>{s.title}</span>
                              <span className="text-sm text-muted">{[s.instructor_name, s.room_name].filter(Boolean).join(" · ")}</span>
                            </span>
                            <span className="w-full max-w-56 text-sm">
                              <span className="font-semibold">{s.confirmed}/{s.capacity}</span>{s.waitlisted > 0 && <span className="text-muted"> · {s.waitlisted} чакащи</span>}
                              <span className="mt-1 block h-2 rounded-full bg-lavender-100"><span className="block h-2 rounded-full bg-mint-500" style={{ width: `${pct}%` }} /></span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section aria-labelledby="ev" className="mt-10">
                <h2 id="ev" className="mb-4 text-2xl font-bold">Следващи събития</h2>
                {d.nextEvents.length === 0 ? <Empty>Няма насрочени събития. <Link className="font-semibold text-plum-800 underline" href="/admin/sabitiya/">Добави събитие</Link></Empty> : (
                  <ul className="grid gap-3 md:grid-cols-2">
                    {d.nextEvents.map((e) => (
                      <li key={e.id} className="card">
                        <p className="text-sm font-semibold text-mint-800">{fmtShortDate(e.starts_at)} · {fmtTime(e.starts_at)}</p>
                        <p className="text-lg font-bold">{e.title}</p>
                        <p className="text-sm text-muted">{e.confirmed} от {e.capacity} места заети</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          );
        }}
      </Load>
    </>
  );
}
