"use client";
import Link from "next/link";
import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { GetForm, Load, useParamsObject } from "@/components/admin/data";
import { AdminHead, AInput, ASelect, Empty, Pager, StatusChip } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import { activateMembershipAction, adminCancelBookingAction, cancelMembershipAction, endCustomerSessionsAction, sellMembershipAction, setRoleAction } from "@/lib/actions/admin";
import { useAuth } from "@/lib/auth";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { fmtDateTime, fmtEur, fmtShortDate, fmtTime, sofiaDay } from "@/lib/format";
import { useRpc } from "@/lib/live";
import { useNow } from "@/lib/now";
import { useAdminList } from "./Catalog";

type Page<T> = { total: number; pageSize: number; rows: T[] };
const qs = (params: Record<string, string>, page: number) => `?${new URLSearchParams({ ...params, page: String(page) })}`;
const pageOf = (v: string | undefined) => Math.max(1, Number(v) || 1);

/* ------------------------------ bookings ------------------------------ */

interface BookingRow { id: string; status: string; created_at: string; starts_at: string; title: string; session_id: string; user_id: string; full_name: string; email: string; membership_name: string | null }

export function BookingsView() {
  const sp = useParamsObject();
  const page = pageOf(sp.page);
  const args = { p_from: sp.ot || null, p_to: sp.do || null, p_status: sp.status || null, p_q: sp.q || null, p_page: page };
  const r = useRpc<Page<BookingRow>>("admin_bookings", args, `bookings|${JSON.stringify(args)}`);
  const { page: _p, ...filters } = sp;
  void _p;
  const now = useNow();
  return (
    <>
      <AdminHead title="Резервации" intro="Всички записвания с филтри. Отказ от админ винаги връща посещението в картата." />
      <GetForm key={JSON.stringify(filters)} className="card mb-6 grid gap-4 md:grid-cols-5 md:items-end" label="Филтър на резервациите">
        <AInput id="f-q" name="q" label="Клиент" defaultValue={sp.q} placeholder="име или имейл" maxLength={100} />
        <AInput id="f-from" name="ot" label="От дата" type="date" defaultValue={sp.ot} />
        <AInput id="f-to" name="do" label="До дата" type="date" defaultValue={sp.do} />
        <ASelect id="f-st" name="status" label="Статус" defaultValue={sp.status ?? ""} options={[["", "Всички"], ["confirmed", "Записани"], ["waitlisted", "Чакащи"], ["cancelled", "Отказани"], ["attended", "Дошли"], ["no_show", "Не дошли"]]} />
        <div className="flex gap-2"><button className="btn-dark btn-sm" type="submit">Филтрирай</button><Link className="btn-ghost btn-sm" href="/admin/rezervatsii/">Изчисти</Link></div>
      </GetForm>
      <Load state={r}>
        {(d) => (
          <>
            {d.rows.length === 0 ? <Empty>Няма резервации по тези критерии.</Empty> : (
              <div className="table-x card p-0">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead><tr className="text-muted"><th className="px-5 py-3">Час</th><th className="pr-4">Клас</th><th className="pr-4">Клиент</th><th className="pr-4">Карта</th><th className="pr-4">Статус</th><th><span className="sr-only">Действие</span></th></tr></thead>
                  <tbody>
                    {d.rows.map((b) => (
                      <tr key={b.id} className="border-t border-lavender-100">
                        <td className="px-5 py-3 whitespace-nowrap">{fmtShortDate(b.starts_at)} · {fmtTime(b.starts_at)}</td>
                        <td className="pr-4"><Link href={`/admin/grafik/chas/?id=${b.session_id}`} className="font-semibold hover:underline">{b.title}</Link></td>
                        <td className="pr-4"><Link href={`/admin/klienti/klient/?id=${b.user_id}`} className="hover:underline">{b.full_name}</Link><br /><span className="text-muted">{b.email}</span></td>
                        <td className="pr-4">{b.membership_name ?? "на място"}</td>
                        <td className="pr-4"><StatusChip status={b.status} /></td>
                        <td className="pr-5 text-right">
                          {(b.status === "confirmed" || b.status === "waitlisted") && new Date(b.starts_at).getTime() > now && (
                            <ActionButton action={adminCancelBookingAction} fields={{ bookingId: b.id }} label="Откажи" className="btn-ghost btn-sm" confirmText={`Да откажем ли резервацията на ${b.full_name}?`} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={page} total={d.total} pageSize={d.pageSize} href={(p) => qs(filters, p)} />
          </>
        )}
      </Load>
    </>
  );
}

/* ------------------------------ cards and prices ------------------------------ */

interface MembershipRow {
  id: string; user_id: string; plan_name: string; status: string; visits_total: number | null; visits_used: number;
  price_cents: number; starts_on: string | null; ends_on: string | null; created_at: string; user_name: string; user_email: string;
}
type PlanRow = { id: string; name: string; price_cents: number; active: boolean };

const PLAN_FIELDS: FieldDef[] = [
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

function planOptions(plans: PlanRow[]) {
  return plans.filter((p) => p.active).map((p) => [p.id, `${p.name} – ${fmtEur(p.price_cents)}`] as const);
}

export function CardsView() {
  const sp = useParamsObject();
  const status = TABS.some(([k]) => k === sp.status) ? sp.status : "requested";
  const list = useRpc<MembershipRow[]>("admin_memberships", { p_status: status }, `cards|${status}`);
  const plans = useAdminList("plans");
  const today = sofiaDay(new Date());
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
        <Load state={list}>
          {(rows) => rows.length === 0 ? <Empty>Няма карти в този списък.</Empty> : (
            <ul className="grid gap-3">
              {rows.map((m) => (
                <li key={m.id} className="card flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-bold text-plum-900"><Link href={`/admin/klienti/klient/?id=${m.user_id}`} className="hover:underline">{m.user_name}</Link> · {m.plan_name}</p>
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
        </Load>
      </section>

      <section aria-labelledby="sell" className="card mb-12">
        <h2 id="sell" className="mb-1 text-xl font-bold">Продай карта на рецепцията</h2>
        <p className="mb-4 text-sm text-muted">Картата е активна веднага.</p>
        <StateForm action={sellMembershipAction} submitLabel="Продай и активирай" resetOnSuccess className="grid gap-4 md:grid-cols-3">
          <AInput id="sell-email" name="email" label="Имейл на клиента" type="email" required autoComplete="off" />
          <ASelect key={plans.data?.length ?? 0} id="sell-plan" name="planId" label="Карта" options={planOptions((plans.data ?? []) as unknown as PlanRow[])} />
          <AInput id="sell-start" name="startsOn" label="Начало" type="date" defaultValue={today} />
        </StateForm>
      </section>

      <section aria-labelledby="plans">
        <h2 id="plans" className="mb-4 text-2xl font-bold">Цени (видове карти)</h2>
        <Load state={plans}>
          {(rows) => (
            <EntityEditor entity="plans" rows={rows} fields={PLAN_FIELDS} addLabel="Нов вид карта" title={(x) => String(x.name)}
              summary={(x) => <>{fmtEur(Number(x.price_cents))} · {x.visits ? `${String(x.visits)} посещения` : "неограничено"} · {String(x.validity_days)} дни{x.highlight ? " · ★" : ""}</>} />
          )}
        </Load>
      </section>
    </>
  );
}

/* ------------------------------ customers ------------------------------ */

interface CustomerRow { id: string; full_name: string; email: string; phone: string | null; role: string; created_at: string; totp: boolean; bookings: number; active_cards: number; last_seen: string | null }

export function CustomersView() {
  const sp = useParamsObject();
  const page = pageOf(sp.page);
  const r = useRpc<Page<CustomerRow>>("admin_customers", { p_q: sp.q || null, p_page: page }, `customers|${sp.q ?? ""}|${page}`);
  return (
    <>
      <AdminHead title="Клиенти" intro={r.data ? `${r.data.total} профила.` : undefined} />
      <GetForm key={sp.q ?? ""} className="card mb-6 flex flex-wrap items-end gap-3" label="Търсене на клиент">
        <div className="min-w-60 flex-1"><AInput id="c-q" name="q" label="Търси" defaultValue={sp.q} placeholder="име, имейл или телефон" maxLength={100} /></div>
        <button className="btn-dark btn-sm" type="submit">Търси</button>
      </GetForm>
      <Load state={r}>
        {(d) => (
          <>
            {d.rows.length === 0 ? <Empty>Няма намерени клиенти.</Empty> : (
              <div className="table-x card p-0">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead><tr className="text-muted"><th className="px-5 py-3">Име</th><th className="pr-4">Контакт</th><th className="pr-4">Резервации</th><th className="pr-4">Активни карти</th><th className="pr-4">Регистриран</th><th className="pr-5">2FA</th></tr></thead>
                  <tbody>
                    {d.rows.map((c) => (
                      <tr key={c.id} className="border-t border-lavender-100">
                        <td className="px-5 py-3"><Link href={`/admin/klienti/klient/?id=${c.id}`} className="font-semibold text-plum-900 hover:underline">{c.full_name}</Link>{c.role === "admin" && <span className="chip ml-2 bg-plum-900 text-white">админ</span>}</td>
                        <td className="pr-4">{c.email}{c.phone && <><br /><span className="text-muted">{c.phone}</span></>}</td>
                        <td className="pr-4">{c.bookings}</td>
                        <td className="pr-4">{c.active_cards}</td>
                        <td className="pr-4 whitespace-nowrap">{fmtShortDate(c.created_at)}</td>
                        <td className="pr-5">{c.totp ? "✓" : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={page} total={d.total} pageSize={d.pageSize} href={(p) => qs(sp.q ? { q: sp.q } : {}, p)} />
          </>
        )}
      </Load>
    </>
  );
}

interface CustomerDetail {
  user: { id: string; full_name: string; email: string; phone: string | null; role: string; created_at: string; totp: boolean; email_confirmed: boolean };
  devices: { ref: string; created_at: string; last_seen_at: string; user_agent: string | null }[];
  bookings: { id: string; status: string; starts_at: string; title: string; session_id: string; membership_name: string | null }[];
  memberships: { id: string; plan_name: string; status: string; visits_total: number | null; visits_used: number; starts_on: string | null; ends_on: string | null }[];
}

export function CustomerView() {
  const { id = "" } = useParamsObject();
  // Opening a customer is recorded in the audit log, so it is loaded once (no auto refresh).
  const r = useRpc<CustomerDetail | null>(id ? "admin_customer" : null, { p_id: id }, `customer|${id}`);
  const plans = useAdminList("plans");
  const me = useAuth().session?.user.id;
  if (!id) return <Empty>Клиентът не е намерен.</Empty>;
  return (
    <Load state={r}>
      {(d) => {
        if (!d) return <Empty>Клиентът не е намерен. <Link className="font-semibold underline" href="/admin/klienti/">Към клиентите</Link></Empty>;
        const { user } = d;
        return (
          <>
            <p className="mb-3"><Link href="/admin/klienti/" className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">← Към клиентите</Link></p>
            <AdminHead title={user.full_name} intro={<>{user.email}{user.phone && ` · ${user.phone}`} · регистриран {fmtShortDate(user.created_at)} · {user.role === "admin" ? "администратор" : "клиент"} · 2FA {user.totp ? "включено" : "изключено"}{!user.email_confirmed && " · имейлът не е потвърден"}</>} />
            <div className="grid gap-8 xl:grid-cols-[1fr_360px]">
              <section aria-labelledby="bk" className="card">
                <h2 id="bk" className="mb-4 text-xl font-bold">Резервации</h2>
                {d.bookings.length === 0 ? <Empty>Още няма резервации.</Empty> : (
                  <ul className="divide-y divide-lavender-100">
                    {d.bookings.map((b) => (
                      <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <span><Link href={`/admin/grafik/chas/?id=${b.session_id}`} className="font-semibold hover:underline">{b.title}</Link> <span className="text-sm text-muted">{fmtShortDate(b.starts_at)} · {fmtTime(b.starts_at)}{b.membership_name && ` · ${b.membership_name}`}</span></span>
                        <StatusChip status={b.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <div className="grid content-start gap-6">
                <section aria-labelledby="cr" className="card">
                  <h2 id="cr" className="mb-4 text-lg font-bold">Карти</h2>
                  {d.memberships.length === 0 ? <p className="text-muted">Няма карти.</p> : (
                    <ul className="mb-4 grid gap-2">
                      {d.memberships.map((m) => (
                        <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span><strong>{m.plan_name}</strong>{m.visits_total != null && ` · ${m.visits_used}/${m.visits_total}`}{m.ends_on && ` · до ${fmtShortDate(m.ends_on)}`}</span>
                          <StatusChip status={m.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {(plans.data?.length ?? 0) > 0 && (
                    <StateForm action={sellMembershipAction} submitLabel="Продай карта" submitClass="btn-primary btn-sm" className="grid gap-3 border-t border-lavender-100 pt-4">
                      <input type="hidden" name="email" value={user.email} />
                      <ASelect id="sell-plan" name="planId" label="Карта" options={planOptions((plans.data ?? []) as unknown as PlanRow[])} />
                      <AInput id="sell-start" name="startsOn" label="Начало" type="date" defaultValue={sofiaDay(new Date())} />
                    </StateForm>
                  )}
                </section>
                <section aria-labelledby="rl" className="card">
                  <h2 id="rl" className="mb-2 text-lg font-bold">Права</h2>
                  <p className="mb-4 text-sm">{user.role === "admin" ? "Администратор – има достъп до админ панела (с код за вход)." : "Клиент – няма достъп до админ панела."}</p>
                  {user.id === me ? (
                    <p className="text-sm text-muted">Това е вашият профил. Собствените си права не можете да променяте.</p>
                  ) : user.role !== "admin" && !user.email_confirmed ? (
                    <p className="text-sm text-muted">Може да стане администратор, след като потвърди имейла си.</p>
                  ) : (
                    <StateForm
                      key={user.role}
                      action={setRoleAction}
                      submitLabel={user.role === "admin" ? "Премахни админ правата" : "Направи администратор"}
                      submitClass={user.role === "admin" ? "btn-outline btn-sm" : "btn-primary btn-sm"}
                      confirmText={user.role === "admin"
                        ? `${user.full_name} вече няма да има достъп до админ панела. Продължаване?`
                        : `${user.full_name} ще вижда всички клиенти, резервации и журнала и ще може да променя всичко. Продължаване?`}
                      className="grid gap-3"
                    >
                      <input type="hidden" name="userId" value={user.id} />
                      <input type="hidden" name="role" value={user.role === "admin" ? "customer" : "admin"} />
                      <PasswordInput name="password" label="Вашата парола (за потвърждение)" autoComplete="current-password" />
                      {user.role !== "admin" && <p className="text-sm text-muted">При първия вход в админ панела ще трябва да си включи 2FA.</p>}
                    </StateForm>
                  )}
                </section>
                <section aria-labelledby="dv" className="card">
                  <h2 id="dv" className="mb-4 text-lg font-bold">Влезли устройства ({d.devices.length})</h2>
                  {d.devices.length > 0 && (
                    <>
                      <ul className="mb-4 grid gap-2 text-sm">
                        {d.devices.map((s) => <li key={s.ref}>{(s.user_agent ?? "Неизвестно устройство").slice(0, 60)}<br /><span className="text-muted">последно {fmtDateTime(s.last_seen_at)}</span></li>)}
                      </ul>
                      <ActionButton action={endCustomerSessionsAction} fields={{ userId: user.id }} label="Отпиши от всички устройства" className="btn-outline btn-sm" confirmText="Клиентът ще трябва да влезе отново." />
                    </>
                  )}
                  <p className="mt-4 text-sm"><Link className="font-semibold text-plum-800 underline" href={`/admin/zhurnal/?target=${user.id}`}>Действия по профила в журнала</Link></p>
                </section>
              </div>
            </div>
          </>
        );
      }}
    </Load>
  );
}
