import Link from "next/link";
import { notFound } from "next/navigation";
import { adminBookAction, adminCancelBookingAction, attendanceAction, cancelSessionAction, updateSessionAction } from "@/app/actions/admin";
import { SessionFields } from "@/components/admin/SessionFields";
import { AdminHead, AInput, Empty, StatusChip } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import { adminSession, sessionAttendees } from "@/lib/admin/queries";
import { listInstructors, listRooms } from "@/lib/catalog";
import { db } from "@/lib/db";
import { fmtDate, fmtTime, requestNow, sofiaDay } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Час" };

export default async function AdminSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/grafik/${id}`);
  const sql = db();
  const s = await adminSession(sql, id);
  if (!s) notFound();
  const [people, rooms, instructors] = await Promise.all([sessionAttendees(sql, id), listRooms(sql, false), listInstructors(sql, false)]);
  const started = new Date(s.starts_at).getTime() <= requestNow();
  const live = people.filter((p) => ["confirmed", "attended", "no_show"].includes(p.status));
  const waiting = people.filter((p) => p.status === "waitlisted");
  const cancelled = people.filter((p) => p.status === "cancelled");
  const duration = Math.round((new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 60000);
  return (
    <>
      <p className="mb-3"><Link href={`/admin/grafik?sedmitsa=${sofiaDay(s.starts_at)}`} className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">← Към графика</Link></p>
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
                      <Link href={`/admin/klienti/${p.user_id}`} className="font-semibold text-plum-900 hover:underline">{p.full_name}</Link>
                      <p className="text-sm text-muted">{p.phone ?? p.email}{p.membership_name ? ` · ${p.membership_name}` : " · плаща на място"}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip status={p.status} />
                      {started && s.status === "scheduled" && (
                        <>
                          {p.status !== "attended" && <ActionButton action={attendanceAction} fields={{ bookingId: p.booking_id, sessionId: s.id, status: "attended" }} label="Дошъл/а" className="btn-primary btn-sm" />}
                          {p.status !== "no_show" && <ActionButton action={attendanceAction} fields={{ bookingId: p.booking_id, sessionId: s.id, status: "no_show" }} label="Не дойде" className="btn-outline btn-sm" />}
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
                    <span><strong>№{p.position}</strong> · <Link href={`/admin/klienti/${p.user_id}`} className="font-semibold hover:underline">{p.full_name}</Link> <span className="text-sm text-muted">{p.email}</span></span>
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
            <section aria-labelledby="edit" className="card">
              <h2 id="edit" className="mb-4 text-lg font-bold">Промени часа</h2>
              <StateForm action={updateSessionAction} submitLabel="Запази промените" className="grid gap-4">
                <input type="hidden" name="_id" value={s.id} />
                <SessionFields prefix="edit" rooms={rooms} instructors={instructors} v={{ roomId: s.room_id, instructorId: s.instructor_id, date: sofiaDay(s.starts_at), time: fmtTime(s.starts_at), durationMin: duration, capacity: s.capacity }} />
              </StateForm>
            </section>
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
}
