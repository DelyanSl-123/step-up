"use client";
import Link from "next/link";
import { SessionFields } from "@/components/admin/SessionFields";
import { Load, useParamsObject } from "@/components/admin/data";
import { AdminHead, AInput, ASelect, Empty, StatusChip } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import { adminBookAction, adminCancelBookingAction, attendanceAction, cancelSessionAction, createSessionsAction, updateSessionAction } from "@/lib/actions/admin";
import { addDays, fmtDate, fmtShortDate, fmtTime, isIsoDay, sofiaDay, weekStart } from "@/lib/format";
import { useRpc } from "@/lib/live";
import { useNow } from "@/lib/now";
import { useAdminList } from "./Catalog";

export interface AdminSession {
  id: string; title: string; class_type_id: string | null; event_id: string | null; starts_at: string; ends_at: string;
  room_id: string; room_name: string; instructor_id: string | null; instructor_name: string | null; capacity: number;
  status: string; note: string | null; color: string; confirmed: number; waitlisted: number;
}
interface Attendee {
  booking_id: string; user_id: string; full_name: string; email: string; phone: string | null; status: string;
  created_at: string; membership_name: string | null; position: number | null;
}

type Room = { id: string; name: string; capacity: number; active: boolean };
type Named = { id: string; name: string; active?: boolean };

function useRoomsAndInstructors() {
  const rooms = useAdminList("rooms");
  const instructors = useAdminList("instructors");
  return {
    rooms: (rooms.data ?? []) as unknown as Room[],
    instructors: (instructors.data ?? []) as unknown as Named[],
    ready: rooms.data != null && instructors.data != null,
  };
}

export function ScheduleView() {
  const sp = useParamsObject();
  const today = sofiaDay(new Date());
  const week = weekStart(isIsoDay(sp.sedmitsa) ? sp.sedmitsa : today);
  const r = useRpc<AdminSession[]>("admin_sessions", { p_from: week, p_days: 7 }, `sessions|${week}`);
  const { rooms, instructors, ready } = useRoomsAndInstructors();
  const classTypes = (useAdminList("class_types").data ?? []) as unknown as Named[];
  const events = (useAdminList("events").data ?? []) as unknown as { id: string; title: string }[];
  const activeRooms = rooms.filter((x) => x.active);
  const whatOptions = [
    ...classTypes.filter((c) => c.active !== false).map((c) => [`class:${c.id}`, `Клас: ${c.name}`] as const),
    ...events.map((e) => [`event:${e.id}`, `Събитие: ${e.title}`] as const),
  ];
  const sessions = r.data ?? [];
  const byDay = new Map<string, AdminSession[]>();
  for (const s of sessions) {
    const d = sofiaDay(s.starts_at);
    byDay.set(d, [...(byDay.get(d) ?? []), s]);
  }
  return (
    <>
      <AdminHead title="График" intro="Добавяйте часове, повтаряйте ги по седмици и отменяйте. Системата не позволява две неща в една зала или един инструктор на две места едновременно." />

      <details id="nov" className="card mb-8 p-0" open={r.data != null && sessions.length === 0}>
        <summary className="flex min-h-14 cursor-pointer items-center px-6 font-bold text-plum-900">＋ Нов час</summary>
        <div className="border-t border-lavender-100 p-6">
          {!ready ? <p className="text-muted">Зареждане…</p> : activeRooms.length === 0 ? <Empty>Първо добавете зала.</Empty> : (
            <StateForm action={createSessionsAction} submitLabel="Добави в графика" className="grid gap-4 md:grid-cols-2">
              <ASelect id="new-what" name="what" label="Клас или събитие" options={whatOptions} />
              <SessionFields prefix="new" rooms={activeRooms} instructors={instructors.filter((i) => i.active !== false)} v={{ roomId: activeRooms[0].id, instructorId: null, date: addDays(today, 1), time: "18:00", durationMin: 60, capacity: Math.min(15, activeRooms[0].capacity) }} />
              <AInput id="new-repeat" name="repeatWeeks" label="Повтори всяка седмица (брой седмици)" type="number" min={1} max={26} defaultValue={1} hint="1 = само веднъж. До 26 седмици. Ако една от датите е заета, нищо не се добавя." />
            </StateForm>
          )}
        </div>
      </details>

      <nav aria-label="Седмица" className="mb-6 flex flex-wrap items-center gap-3">
        <Link className="btn-outline btn-sm" href={`?sedmitsa=${addDays(week, -7)}`} aria-label="Предишна седмица">←</Link>
        <span className="font-display text-lg font-bold">{fmtShortDate(week)} – {fmtShortDate(addDays(week, 6))}</span>
        <Link className="btn-outline btn-sm" href={`?sedmitsa=${addDays(week, 7)}`} aria-label="Следваща седмица">→</Link>
        <Link className="btn-ghost btn-sm" href="/admin/grafik/">Тази седмица</Link>
      </nav>

      <Load state={r}>
        {() => sessions.length === 0 ? <Empty>Няма часове през тази седмица.</Empty> : (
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
                          <td className="text-right"><Link className="btn-ghost btn-sm" href={`/admin/grafik/chas/?id=${s.id}`} aria-label={`Отвори ${s.title} ${fmtTime(s.starts_at)}`}>Отвори</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        )}
      </Load>
    </>
  );
}

export function SessionView() {
  const { id = "" } = useParamsObject();
  const r = useRpc<{ session: AdminSession; attendees: Attendee[] } | null>(id ? "admin_session" : null, { p_id: id }, `session|${id}`, 60);
  const { rooms, instructors } = useRoomsAndInstructors();
  const now = useNow();
  if (!id || (r.data === null && !r.loading && !r.error)) return <Empty>Часът не е намерен. <Link className="font-semibold underline" href="/admin/grafik/">Към графика</Link></Empty>;
  return (
    <Load state={r}>
      {(d) => {
        if (!d) return <Empty>Часът не е намерен.</Empty>;
        const s = d.session;
        const people = d.attendees;
        const started = new Date(s.starts_at).getTime() <= now;
        const live = people.filter((p) => ["confirmed", "attended", "no_show"].includes(p.status));
        const waiting = people.filter((p) => p.status === "waitlisted");
        const cancelled = people.filter((p) => p.status === "cancelled");
        const duration = Math.round((new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 60000);
        return (
          <>
            <p className="mb-3"><Link href={`/admin/grafik/?sedmitsa=${sofiaDay(s.starts_at)}`} className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">← Към графика</Link></p>
            <AdminHead
              title={s.title}
              intro={<span className="first-letter:uppercase">{fmtDate(s.starts_at)}, {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)} · {s.room_name}{s.instructor_name ? ` · ${s.instructor_name}` : ""}</span>}
              actions={<span className={`chip py-2 ${s.status === "cancelled" ? "bg-danger-bg text-danger" : "bg-mint-100 text-mint-900"}`}>{s.status === "cancelled" ? "Отменен" : `${s.confirmed}/${s.capacity} записани`}</span>}
            />
            {s.status === "cancelled" && s.note && <p className="mb-6 rounded-[var(--radius-sm)] bg-danger-bg p-3 text-danger">Причина: {s.note}</p>}

            <div className="grid gap-8 xl:grid-cols-[1fr_380px]">
              <div className="grid content-start gap-8">
                <section aria-labelledby="att" className="card">
                  <h2 id="att" className="mb-4 text-xl font-bold">Записани ({live.length})</h2>
                  {live.length === 0 ? <Empty>Още няма записани.</Empty> : (
                    <ul className="divide-y divide-lavender-100">
                      {live.map((p) => (
                        <li key={p.booking_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <div>
                            <Link href={`/admin/klienti/klient/?id=${p.user_id}`} className="font-semibold text-plum-900 hover:underline">{p.full_name}</Link>
                            <p className="text-sm text-muted">{p.phone ?? p.email}{p.membership_name ? ` · ${p.membership_name}` : " · плаща на място"}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusChip status={p.status} />
                            {started && s.status === "scheduled" && (
                              <>
                                {p.status !== "attended" && <ActionButton action={attendanceAction} fields={{ bookingId: p.booking_id, status: "attended" }} label="Дошъл/а" className="btn-primary btn-sm" />}
                                {p.status !== "no_show" && <ActionButton action={attendanceAction} fields={{ bookingId: p.booking_id, status: "no_show" }} label="Не дойде" className="btn-outline btn-sm" />}
                              </>
                            )}
                            {!started && p.status === "confirmed" && (
                              <ActionButton action={adminCancelBookingAction} fields={{ bookingId: p.booking_id }} label="Откажи" className="btn-ghost btn-sm" confirmText={`Да откажем ли резервацията на ${p.full_name}? Посещението ще бъде върнато в картата.`} />
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section aria-labelledby="wl" className="card">
                  <h2 id="wl" className="mb-4 text-xl font-bold">Чакащи ({waiting.length})</h2>
                  {waiting.length === 0 ? <p className="text-muted">Няма чакащи. При освободено място първият в списъка се записва автоматично.</p> : (
                    <ol className="divide-y divide-lavender-100">
                      {waiting.map((p) => (
                        <li key={p.booking_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <span><strong>№{p.position}</strong> · <Link href={`/admin/klienti/klient/?id=${p.user_id}`} className="font-semibold hover:underline">{p.full_name}</Link> <span className="text-sm text-muted">{p.email}</span></span>
                          {!started && <ActionButton action={adminCancelBookingAction} fields={{ bookingId: p.booking_id }} label="Махни" className="btn-ghost btn-sm" />}
                        </li>
                      ))}
                    </ol>
                  )}
                  {cancelled.length > 0 && <p className="mt-4 text-sm text-muted">Отказали: {cancelled.length}</p>}
                </section>
              </div>

              {s.status === "scheduled" && !started && (
                <div className="grid content-start gap-6">
                  <section aria-labelledby="add" className="card">
                    <h2 id="add" className="mb-4 text-lg font-bold">Запиши клиент</h2>
                    <StateForm action={adminBookAction} submitLabel="Запиши" resetOnSuccess className="grid gap-4">
                      <input type="hidden" name="sessionId" value={s.id} />
                      <AInput id="book-email" name="email" label="Имейл на клиента" type="email" required autoComplete="off" />
                    </StateForm>
                  </section>
                  {rooms.length > 0 && (
                    <section aria-labelledby="edit" className="card">
                      <h2 id="edit" className="mb-4 text-lg font-bold">Промени часа</h2>
                      <StateForm action={updateSessionAction} submitLabel="Запази промените" className="grid gap-4">
                        <input type="hidden" name="_id" value={s.id} />
                        <SessionFields key={`${s.starts_at}|${s.capacity}|${s.room_id}|${s.instructor_id}`} prefix="edit" rooms={rooms} instructors={instructors} v={{ roomId: s.room_id, instructorId: s.instructor_id, date: sofiaDay(s.starts_at), time: fmtTime(s.starts_at), durationMin: duration, capacity: s.capacity }} />
                      </StateForm>
                    </section>
                  )}
                  <section aria-labelledby="cx" className="card border-2 border-danger-bg">
                    <h2 id="cx" className="mb-2 text-lg font-bold text-danger">Отмени часа</h2>
                    <p className="mb-4 text-sm text-muted">Всички записани и чакащи получават имейл, посещенията се връщат в картите.</p>
                    <StateForm action={cancelSessionAction} submitLabel="Отмени часа" submitClass="btn-danger btn-sm" className="grid gap-4" confirmText="Сигурни ли сте? Всички записани ще бъдат уведомени.">
                      <input type="hidden" name="_id" value={s.id} />
                      <AInput id="cx-note" name="note" label="Причина (вижда се от клиентите)" maxLength={300} placeholder="напр. болест на инструктора" />
                    </StateForm>
                  </section>
                </div>
              )}
            </div>
          </>
        );
      }}
    </Load>
  );
}
