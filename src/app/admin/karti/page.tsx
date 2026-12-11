import Link from "next/link";
import { activateMembershipAction, cancelMembershipAction, sellMembershipAction } from "@/app/actions/admin";
import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { AdminHead, AInput, ASelect, Empty, StatusChip } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import { listMemberships, listPlans } from "@/lib/booking/memberships";
import { db } from "@/lib/db";
import { fmtEur, fmtShortDate, requestNow, sofiaDay } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Карти и цени" };

const FIELDS: FieldDef[] = [
  { name: "name", label: "Име", type: "text", required: true, maxLength: 80 },
  { name: "kind", label: "Вид", type: "select", options: [["single", "Единично посещение"], ["pack", "Карта с посещения"], ["unlimited", "Неограничена"]] },
  { name: "visits", label: "Брой посещения", type: "number", min: 1, max: 500, hint: "Празно за неограничена карта." },
  { name: "validity_days", label: "Валидност (дни)", type: "number", required: true, min: 1, max: 730, initial: "30" },
  { name: "price_cents", label: "Цена (€)", type: "eur", required: true },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "description", label: "Кратко описание", type: "textarea", maxLength: 500 },
  { name: "highlight", label: "Открояване („Най-изгодна“)", type: "checkbox" },
  { name: "active", label: "Продава се", type: "checkbox" },
];

const TABS = [["requested", "Заявени"], ["active", "Активни"], ["expired", "Изтекли"], ["cancelled", "Анулирани"]] as const;

export default async function CardsAdmin({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin("/admin/karti");
  const sp = await searchParams;
  const status = TABS.some(([k]) => k === sp.status) ? sp.status! : "requested";
  const sql = db();
  const [plans, list] = await Promise.all([listPlans(sql, false), listMemberships(sql, status)]);
  const today = sofiaDay(new Date(requestNow()));
  return (
    <>
      <AdminHead title="Карти и цени" intro="Клиентите заявяват карта онлайн и плащат на рецепцията. След плащане я активирате тук – от този ден тече валидността." />

      <section aria-labelledby="cards" className="mb-12">
        <nav aria-label="Статус на картите" className="mb-4 flex flex-wrap gap-2">
          {TABS.map(([k, l]) => (
            <Link key={k} href={`?status=${k}`} aria-current={status === k ? "page" : undefined} className={`chip min-h-11 px-4 ${status === k ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>{l}</Link>
          ))}
        </nav>
        <h2 id="cards" className="sr-only">Карти: {TABS.find(([k]) => k === status)?.[1]}</h2>
        {list.length === 0 ? <Empty>Няма карти в този списък.</Empty> : (
          <ul className="grid gap-3">
            {list.map((m) => (
              <li key={m.id} className="card flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-bold text-plum-900"><Link href={`/admin/klienti/${m.user_id}`} className="hover:underline">{m.user_name}</Link> · {m.plan_name}</p>
                  <p className="text-sm text-muted">
                    {m.user_email} · {fmtEur(m.price_cents)} · заявена {fmtShortDate(m.created_at)}
                    {m.starts_on && <> · {fmtShortDate(m.starts_on)} – {fmtShortDate(m.ends_on!)}</>}
                    {m.visits_total != null && <> · използвани {m.visits_used}/{m.visits_total}</>}
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <StatusChip status={m.status} />
                  {m.status === "requested" && (
                    <StateForm action={activateMembershipAction} submitLabel="Платена – активирай" submitClass="btn-primary btn-sm" className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={m.id} />
                      <AInput id={`start-${m.id}`} name="startsOn" label="Начало" type="date" defaultValue={today} />
                    </StateForm>
                  )}
                  {(m.status === "requested" || m.status === "active") && (
                    <ActionButton action={cancelMembershipAction} fields={{ id: m.id }} label="Анулирай" className="btn-ghost btn-sm text-danger" confirmText="Да анулираме ли картата?" />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="sell" className="card mb-12">
        <h2 id="sell" className="mb-1 text-xl font-bold">Продай карта на рецепцията</h2>
        <p className="mb-4 text-sm text-muted">Картата е активна веднага.</p>
        <StateForm action={sellMembershipAction} submitLabel="Продай и активирай" resetOnSuccess className="grid gap-4 md:grid-cols-3">
          <AInput id="sell-email" name="email" label="Имейл на клиента" type="email" required autoComplete="off" />
          <ASelect id="sell-plan" name="planId" label="Карта" options={plans.filter((p) => p.active).map((p) => [p.id, `${p.name} – ${fmtEur(p.price_cents)}`] as const)} />
          <AInput id="sell-start" name="startsOn" label="Начало" type="date" defaultValue={today} />
        </StateForm>
      </section>

      <section aria-labelledby="plans">
        <h2 id="plans" className="mb-4 text-2xl font-bold">Цени (видове карти)</h2>
        <EntityEditor entity="plans" rows={plans as unknown as Record<string, unknown>[]} fields={FIELDS} addLabel="Нов вид карта" title={(r) => String(r.name)}
          summary={(r) => <>{fmtEur(Number(r.price_cents))} · {r.visits ? `${r.visits} посещения` : "неограничено"} · {String(r.validity_days)} дни{r.highlight ? " · ★" : ""}</>} />
      </section>
    </>
  );
}
