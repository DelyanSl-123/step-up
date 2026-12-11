import Link from "next/link";
import { notFound } from "next/navigation";
import { endCustomerSessionsAction, sellMembershipAction } from "@/app/actions/admin";
import { AdminHead, AInput, ASelect, Empty, StatusChip } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import { customerDetail } from "@/lib/admin/queries";
import { listPlans, myMemberships } from "@/lib/booking/memberships";
import { db } from "@/lib/db";
import { fmtDateTime, fmtEur, fmtShortDate, fmtTime, requestNow, sofiaDay } from "@/lib/format";
import { getCtx, requireAdmin } from "@/lib/request";

export const metadata = { title: "Клиент" };

export default async function CustomerAdmin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/klienti/${id}`);
  const sql = db();
  const d = await customerDetail(sql, await getCtx(), id);
  if (!d) notFound();
  const [cards, plans] = await Promise.all([myMemberships(sql, id), listPlans(sql, true)]);
  const { user } = d;
  return (
    <>
      <p className="mb-3"><Link href="/admin/klienti" className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">← Към клиентите</Link></p>
      <AdminHead title={user.full_name} intro={<>{user.email}{user.phone && ` · ${user.phone}`} · регистриран {fmtShortDate(user.created_at)} · 2FA {user.totp_enabled_at ? "включено" : "изключено"}</>} />
      {user.deleted_at && <p className="mb-6 rounded-[var(--radius-sm)] bg-warn-bg p-3 font-semibold">Профилът е изтрит от клиента на {fmtShortDate(user.deleted_at)}. Данните са анонимизирани.</p>}
      <div className="grid gap-8 xl:grid-cols-[1fr_360px]">
        <section aria-labelledby="bk" className="card">
          <h2 id="bk" className="mb-4 text-xl font-bold">Резервации</h2>
          {d.bookings.length === 0 ? <Empty>Още няма резервации.</Empty> : (
            <ul className="divide-y divide-lavender-100">
              {d.bookings.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span><Link href={`/admin/grafik/${b.session_id}`} className="font-semibold hover:underline">{b.title}</Link> <span className="text-sm text-muted">{fmtShortDate(b.starts_at)} · {fmtTime(b.starts_at)}{b.membership_name && ` · ${b.membership_name}`}</span></span>
                  <StatusChip status={b.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="grid content-start gap-6">
          <section aria-labelledby="cr" className="card">
            <h2 id="cr" className="mb-4 text-lg font-bold">Карти</h2>
            {cards.length === 0 ? <p className="text-muted">Няма карти.</p> : (
              <ul className="mb-4 grid gap-2">
                {cards.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span><strong>{m.plan_name}</strong> · {fmtEur(m.price_cents)}{m.visits_total != null && ` · ${m.visits_used}/${m.visits_total}`}{m.ends_on && ` · до ${fmtShortDate(m.ends_on)}`}</span>
                    <StatusChip status={m.status} />
                  </li>
                ))}
              </ul>
            )}
            {!user.deleted_at && plans.length > 0 && (
              <StateForm action={sellMembershipAction} submitLabel="Продай карта" submitClass="btn-primary btn-sm" className="grid gap-3 border-t border-lavender-100 pt-4">
                <input type="hidden" name="userId" value={user.id} />
                <ASelect id="sell-plan" name="planId" label="Карта" options={plans.map((p) => [p.id, `${p.name} – ${fmtEur(p.price_cents)}`] as const)} />
                <AInput id="sell-start" name="startsOn" label="Начало" type="date" defaultValue={sofiaDay(new Date(requestNow()))} />
              </StateForm>
            )}
          </section>
          <section aria-labelledby="dv" className="card">
            <h2 id="dv" className="mb-4 text-lg font-bold">Влезли устройства ({d.sessions.length})</h2>
            {d.sessions.length > 0 && (
              <>
                <ul className="mb-4 grid gap-2 text-sm">
                  {d.sessions.map((s) => <li key={s.ref}>{(s.user_agent ?? "Неизвестно устройство").slice(0, 60)}<br /><span className="text-muted">последно {fmtDateTime(s.last_seen_at)}</span></li>)}
                </ul>
                <ActionButton action={endCustomerSessionsAction} fields={{ userId: user.id }} label="Отпиши от всички устройства" className="btn-outline btn-sm" confirmText="Клиентът ще трябва да влезе отново." />
              </>
            )}
            <p className="mt-4 text-sm"><Link className="font-semibold text-plum-800 underline" href={`/admin/zhurnal?target=${user.id}`}>Действия по профила в журнала</Link></p>
          </section>
        </div>
      </div>
    </>
  );
}
