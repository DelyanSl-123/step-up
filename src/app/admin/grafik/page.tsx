import Link from "next/link";
import { createSessionsAction } from "@/app/actions/admin";
import { SessionFields } from "@/components/admin/SessionFields";
import { AdminHead, AInput, ASelect, Empty } from "@/components/admin/ui";
import { StateForm } from "@/components/ui/StateForm";
import { adminSessions } from "@/lib/admin/queries";
import { listClassTypes, listEvents, listInstructors, listRooms } from "@/lib/catalog";
import { db } from "@/lib/db";
import { addDays, fmtDate, fmtShortDate, fmtTime, isIsoDay, requestNow, sofiaDay, weekStart } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "График" };

export default async function AdminSchedule({ searchParams }: { searchParams: Promise<{ sedmitsa?: string }> }) {
  await requireAdmin("/admin/grafik");
  const sp = await searchParams;
  const today = sofiaDay(new Date(requestNow()));
  const week = weekStart(isIsoDay(sp.sedmitsa) ? sp.sedmitsa : today);
  const sql = db();
  const [sessions, rooms, instructors, classTypes, events] = await Promise.all([
    adminSessions(sql, week, 7),
    listRooms(sql, true),
    listInstructors(sql, true),
    listClassTypes(sql, true),
    listEvents(sql, { onlyPublished: false, upcomingOnly: false, limit: 100 }),
  ]);
  const byDay = new Map<string, typeof sessions>();
  for (const s of sessions) {
    const d = sofiaDay(s.starts_at);
    byDay.set(d, [...(byDay.get(d) ?? []), s]);
  }
  const whatOptions = [
    ...classTypes.map((c) => [`class:${c.id}`, `Клас: ${c.name}`] as const),
    ...[...new Map(events.map((e) => [e.id, e])).values()].map((e) => [`event:${e.id}`, `Събитие: ${e.title}`] as const),
  ];
  return (
    <>
      <AdminHead title="График" intro="Добавяйте часове, повтаряйте ги по седмици и отменяйте. Системата не позволява две неща в една зала или един инструктор на две места едновременно." />

      <details id="nov" className="card mb-8 p-0" open={sessions.length === 0}>
        <summary className="flex min-h-14 cursor-pointer items-center px-6 font-bold text-plum-900">＋ Нов час</summary>
        <div className="border-t border-lavender-100 p-6">
          {rooms.length === 0 ? <Empty>Първо добавете зала.</Empty> : (
            <StateForm action={createSessionsAction} submitLabel="Добави в графика" className="grid gap-4 md:grid-cols-2">
              <ASelect id="new-what" name="what" label="Клас или събитие" options={whatOptions} />
              <SessionFields prefix="new" rooms={rooms} instructors={instructors} v={{ roomId: rooms[0].id, instructorId: null, date: addDays(today, 1), time: "18:00", durationMin: 60, capacity: Math.min(15, rooms[0].capacity) }} />
              <AInput id="new-repeat" name="repeatWeeks" label="Повтори всяка седмица (брой седмици)" type="number" min={1} max={26} defaultValue={1} hint="1 = само веднъж. До 26 седмици. Ако една от датите е заета, нищо не се добавя." />
            </StateForm>
          )}
        </div>
      </details>

      <nav aria-label="Седмица" className="mb-6 flex flex-wrap items-center gap-3">
        <Link className="btn-outline btn-sm" href={`?sedmitsa=${addDays(week, -7)}`} aria-label="Предишна седмица">←</Link>
        <span className="font-display text-lg font-bold">{fmtShortDate(week)} – {fmtShortDate(addDays(week, 6))}</span>
        <Link className="btn-outline btn-sm" href={`?sedmitsa=${addDays(week, 7)}`} aria-label="Следваща седмица">→</Link>
        <Link className="btn-ghost btn-sm" href="/admin/grafik">Тази седмица</Link>
      </nav>

      {sessions.length === 0 ? <Empty>Няма часове през тази седмица.</Empty> : (
        <div className="grid gap-8">
          {[...byDay.entries()].map(([day, list]) => (
            <section key={day} aria-label={fmtDate(day)}>
              <h2 className="mb-3 text-xl font-bold first-letter:uppercase">{fmtDate(day)}</h2>
              <div className="table-x">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead><tr className="text-muted"><th className="py-2 pr-4">Час</th><th className="pr-4">Клас</th><th className="pr-4">Зала</th><th className="pr-4">Инструктор</th><th className="pr-4">Места</th><th><span className="sr-only">Действие</span></th></tr></thead>
                  <tbody>
                    {list.map((s) => (
                      <tr key={s.id} className="border-t border-lavender-100">
                        <td className="py-3 pr-4 font-bold whitespace-nowrap">{fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}</td>
                        <td className="pr-4">
                          <span className={s.status === "cancelled" ? "text-muted line-through" : "font-semibold"}>{s.title}</span>
                          {s.event_id && <span className="chip ml-2 bg-lavender-100 text-plum-800">Събитие</span>}
                          {s.status === "cancelled" && <span className="chip ml-2 bg-danger-bg text-danger">Отменен</span>}
                        </td>
                        <td className="pr-4">{s.room_name}</td>
                        <td className="pr-4">{s.instructor_name ?? "–"}</td>
                        <td className="pr-4 whitespace-nowrap">{s.confirmed}/{s.capacity}{s.waitlisted > 0 && ` (+${s.waitlisted})`}</td>
                        <td className="text-right"><Link className="btn-ghost btn-sm" href={`/admin/grafik/${s.id}`} aria-label={`Отвори ${s.title} ${fmtTime(s.starts_at)}`}>Отвори</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
