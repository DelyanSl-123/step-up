"use client";
import Link from "next/link";
import { useState } from "react";
import { BarChart } from "@/components/admin/BarChart";
import { GetForm, Load, useParamsObject } from "@/components/admin/data";
import { AdminHead, AInput, ASelect, Empty, Pager, Stat } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import { messageHandledAction, verifyAuditAction } from "@/lib/actions/admin";
import { auditActionLabel } from "@/lib/audit-labels";
import { csvCell } from "@/lib/csv";
import { TOPICS } from "@/lib/contact-topics";
import { fmtDateTime, fmtEur, fmtShortDate } from "@/lib/format";
import { useRpc } from "@/lib/live";
import { ApiError, rpc } from "@/lib/supabase";

/* ------------------------------ messages ------------------------------ */

interface Message { id: string; name: string; email: string; phone: string | null; topic: string; message: string; created_at: string }

export function MessagesView() {
  const archive = useParamsObject().arhiv === "1";
  const r = useRpc<Message[]>("admin_messages", { p_open: !archive }, `msgs|${archive}`, 120);
  return (
    <>
      <AdminHead title="Съобщения" intro="Запитвания от формата за контакт. Отговорете по имейл или телефон и отбележете като обработено." />
      <nav aria-label="Списък" className="mb-6 flex gap-2">
        <Link href="/admin/saobshteniya/" aria-current={!archive ? "page" : undefined} className={`chip min-h-11 px-4 ${!archive ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>Нови</Link>
        <Link href="?arhiv=1" aria-current={archive ? "page" : undefined} className={`chip min-h-11 px-4 ${archive ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>Обработени</Link>
      </nav>
      <Load state={r}>
        {(rows) => rows.length === 0 ? <Empty>{archive ? "Няма обработени съобщения." : "Няма нови съобщения. 🎉"}</Empty> : (
          <ul className="grid gap-4">
            {rows.map((m) => (
              <li key={m.id} className="card">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-plum-900">{m.name} <span className="chip ml-1 bg-lavender-100 text-plum-800">{TOPICS[m.topic] ?? m.topic}</span></p>
                    <p className="text-sm text-muted">
                      <a className="underline" href={`mailto:${m.email}`}>{m.email}</a>{m.phone && <> · <a className="underline" href={`tel:${m.phone.replace(/\s/g, "")}`}>{m.phone}</a></>} · {fmtDateTime(m.created_at)}
                    </p>
                  </div>
                  <ActionButton action={messageHandledAction} fields={{ id: m.id, handled: archive ? "0" : "1" }} label={archive ? "Върни в нови" : "Обработено ✓"} className={archive ? "btn-ghost btn-sm" : "btn-primary btn-sm"} />
                </div>
                <p className="whitespace-pre-line">{m.message}</p>
              </li>
            ))}
          </ul>
        )}
      </Load>
    </>
  );
}

/* ------------------------------ reports ------------------------------ */

interface Reports {
  weekly: { week: string; bookings: number; attended: number; cancelled: number }[];
  byClass: { title: string; sessions: number; seats: number; taken: number }[];
  byInstructor: { name: string; sessions: number; taken: number }[];
  byHour: { hour: number; taken: number; seats: number }[];
  cardsSold: { month: string; count: number; revenue_cents: number }[];
  totals: { bookings: number; customers: number; revenue_cents: number; noShowRate: number | null };
}

const RANGES = [[4, "4 седмици"], [12, "12 седмици"], [26, "6 месеца"], [52, "1 година"]] as const;
const pct = (v: number) => `${Math.round(v)}%`;

export function ReportsView() {
  const sp = useParamsObject();
  const weeks = RANGES.find(([w]) => String(w) === sp.sedmitsi)?.[0] ?? 12;
  const r = useRpc<Reports>("admin_reports", { p_weeks: weeks }, `reports|${weeks}`);
  return (
    <>
      <AdminHead title="Отчети" intro="Минали часове в избрания период. „Заети места“ = записани, дошли и неявили се." />
      <nav aria-label="Период" className="mb-6 flex flex-wrap gap-2">
        {RANGES.map(([w, l]) => (
          <Link key={w} href={`?sedmitsi=${w}`} aria-current={w === weeks ? "page" : undefined} className={`chip min-h-11 px-4 ${w === weeks ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>{l}</Link>
        ))}
      </nav>
      <Load state={r}>
        {(d) => {
          const fill = d.byClass.reduce((a, c) => ({ s: a.s + Number(c.seats), t: a.t + Number(c.taken) }), { s: 0, t: 0 });
          return (
            <>
              <div className="mb-8 grid grid-cols-2 gap-4 xl:grid-cols-4">
                <Stat tone="plum" label="Заети места" value={d.totals.bookings} />
                <Stat tone="mint" label="Средна запълненост" value={fill.s ? pct((fill.t / fill.s) * 100) : "–"} />
                <Stat label="Различни клиенти" value={d.totals.customers} />
                <Stat label="Продадени карти" value={fmtEur(d.totals.revenue_cents)} note={d.totals.noShowRate == null ? undefined : `${Math.round(d.totals.noShowRate * 100)}% неявили се (от отбелязаните)`} />
              </div>
              <div className="grid gap-6 xl:grid-cols-2">
                <BarChart title="Заети места по седмици" data={d.weekly.map((w) => ({ label: `седм. ${fmtShortDate(w.week)}`, value: Number(w.bookings), note: `${w.cancelled} отказани` }))} />
                <BarChart title="Приходи от карти по месеци" data={d.cardsSold.map((m) => ({ label: m.month, value: Number(m.revenue_cents), note: `${m.count} карти` }))} format={(v) => fmtEur(v)} />
                <BarChart horizontal title="Запълненост по клас" data={d.byClass.map((c) => ({ label: c.title, value: c.seats ? Math.round((c.taken / c.seats) * 100) : 0, note: `${c.taken}/${c.seats} места, ${c.sessions} часа` }))} format={pct} />
                <BarChart horizontal title="Заети места по инструктор" data={d.byInstructor.map((i) => ({ label: i.name, value: Number(i.taken), note: `${i.sessions} часа` }))} />
                <BarChart title="Запълненост по начален час" data={d.byHour.map((h) => ({ label: `${String(h.hour).padStart(2, "0")}:00`, value: h.seats ? Math.round((h.taken / h.seats) * 100) : 0, note: `${h.taken}/${h.seats}` }))} format={pct} />
              </div>
            </>
          );
        }}
      </Load>
    </>
  );
}

/* ------------------------------ audit log ------------------------------ */

interface AuditRow {
  id: number; at: string; request_id: string; actor_type: string; actor_id: string | null; session_ref: string | null; ip: string | null;
  user_agent: string | null; action: string; target_type: string | null; target_id: string | null; result: string; reason: string | null;
  data: Record<string, unknown> | null; hash: string; actor_name: string | null; actor_email: string | null;
}

const RESULT: Record<string, [string, string]> = {
  success: ["успех", "bg-mint-100 text-mint-900"],
  failure: ["неуспех", "bg-warn-bg text-ink"],
  blocked: ["блокирано", "bg-danger-bg text-danger"],
};

const AUDIT_KEYS = ["ot", "do", "actor", "action", "result", "target"] as const;

function auditArgs(sp: Record<string, string>) {
  return { p_from: sp.ot || null, p_to: sp.do || null, p_actor: sp.actor || null, p_action: sp.action || null, p_result: sp.result || null, p_target: sp.target || null };
}


function ExportButton({ sp }: { sp: Record<string, string> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const rows = await rpc<AuditRow[]>("admin_audit_export", auditArgs(sp));
      const cols = ["id", "at", "actor_type", "actor_name", "actor_email", "action", "result", "reason", "target_type", "target_id", "ip", "user_agent", "request_id", "session_ref", "data", "hash"] as const;
      const lines = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))];
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
      a.download = `stepup-zhurnal-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Експортът не успя.");
    }
    setBusy(false);
  };
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" className="btn-outline btn-sm" onClick={run} disabled={busy}>{busy ? "Подготовка…" : "Изтегли CSV"}</button>
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </span>
  );
}

export function AuditView() {
  const sp = useParamsObject();
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = Object.fromEntries(AUDIT_KEYS.filter((k) => sp[k]).map((k) => [k, sp[k]])) as Record<string, string>;
  const args = { ...auditArgs(sp), p_page: page };
  const r = useRpc<{ total: number; pageSize: number; rows: AuditRow[] }>("admin_audit", args, `audit|${JSON.stringify(args)}`);
  return (
    <>
      <AdminHead
        title="Журнал на действията"
        intro="Всяка стъпка при вход, всяка промяна на данни и всяко админ действие. Записите не могат да се променят; веригата от хешове показва, ако някой ги е пипал."
        actions={<ExportButton sp={sp} />}
      />
      <section className="card mb-6" aria-label="Проверка на журнала">
        <StateForm action={verifyAuditAction} submitLabel="Провери целостта" submitClass="btn-dark btn-sm" className="flex flex-wrap items-center gap-4">
          <p className="text-sm text-muted">Преизчислява хешовете на всички записи.</p>
        </StateForm>
      </section>
      <GetForm key={JSON.stringify(filters)} className="card mb-6 grid gap-4 md:grid-cols-3 xl:grid-cols-6 xl:items-end" label="Филтър на журнала">
        <AInput id="a-from" name="ot" label="От" type="date" defaultValue={sp.ot} />
        <AInput id="a-to" name="do" label="До" type="date" defaultValue={sp.do} />
        <AInput id="a-actor" name="actor" label="Потребител" defaultValue={sp.actor} placeholder="име или имейл" maxLength={100} />
        <AInput id="a-action" name="action" label="Действие" defaultValue={sp.action} placeholder="напр. auth.login" maxLength={80} />
        <ASelect id="a-res" name="result" label="Резултат" defaultValue={sp.result ?? ""} options={[["", "Всички"], ["success", "Успех"], ["failure", "Неуспех"], ["blocked", "Блокирано"]]} />
        <div className="flex gap-2">
          {sp.target && <input type="hidden" name="target" value={sp.target} />}
          <button className="btn-dark btn-sm" type="submit">Филтрирай</button>
          <Link className="btn-ghost btn-sm" href="/admin/zhurnal/">Изчисти</Link>
        </div>
      </GetForm>
      {sp.target && <p className="mb-4 text-sm">Само записи за обект <code className="rounded bg-lavender-100 px-1">{sp.target}</code>.</p>}
      <Load state={r}>
        {(d) => (
          <>
            {d.rows.length === 0 ? <Empty>Няма записи по тези критерии.</Empty> : (
              <div className="table-x card p-0">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead><tr className="text-muted"><th className="px-5 py-3">№</th><th className="pr-4">Кога</th><th className="pr-4">Кой</th><th className="pr-4">Действие</th><th className="pr-4">Резултат</th><th className="pr-5">Обект</th></tr></thead>
                  <tbody>
                    {d.rows.map((x) => {
                      const [rl, rc] = RESULT[x.result] ?? [x.result, ""];
                      return (
                        <tr key={x.id} className="border-t border-lavender-100">
                          <td className="px-5 py-2"><Link href={`/admin/zhurnal/zapis/?id=${x.id}`} className="font-semibold text-plum-800 underline-offset-4 hover:underline" aria-label={`Запис ${x.id}`}>{x.id}</Link></td>
                          <td className="pr-4 whitespace-nowrap">{fmtDateTime(x.at)}</td>
                          <td className="pr-4">{x.actor_name ?? <span className="text-muted">{x.actor_type === "guest" ? "гост" : x.actor_type === "system" ? "система" : x.actor_type}</span>}</td>
                          <td className="pr-4"><Link href={`/admin/zhurnal/zapis/?id=${x.id}`} className="hover:underline">{auditActionLabel(x.action)}</Link>{x.reason && <span className="text-muted"> · {x.reason}</span>}</td>
                          <td className="pr-4"><span className={`chip ${rc}`}>{rl}</span></td>
                          <td className="pr-5 text-muted">{x.target_type ?? ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={page} total={d.total} pageSize={d.pageSize} href={(p) => `?${new URLSearchParams({ ...filters, page: String(p) })}`} />
          </>
        )}
      </Load>
    </>
  );
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export function AuditRowView() {
  const { id = "" } = useParamsObject();
  const n = Number(id);
  const r = useRpc<AuditRow | null>(Number.isInteger(n) && n > 0 ? "admin_audit_row" : null, { p_id: n }, `audit-row|${n}`);
  if (!(Number.isInteger(n) && n > 0)) return <Empty>Записът не е намерен.</Empty>;
  return (
    <Load state={r}>
      {(x) => {
        if (!x) return <Empty>Записът не е намерен.</Empty>;
        const entries = Object.entries(x.data ?? {});
        const isDiff = entries.length > 0 && entries.every(([, v]) => v && typeof v === "object" && "from" in (v as object) && "to" in (v as object));
        const meta: [string, React.ReactNode][] = [
          ["Кога", fmtDateTime(x.at)],
          ["Кой", <>{x.actor_name ?? x.actor_type}{x.actor_id && <> · <Link className="underline" href={`/admin/klienti/klient/?id=${x.actor_id}`}>профил</Link></>}</>],
          ["Резултат", x.result + (x.reason ? ` (${x.reason})` : "")],
          ["Обект", x.target_type ? <>{x.target_type} · <Link className="underline" href={`/admin/zhurnal/?target=${encodeURIComponent(x.target_id ?? "")}`}>{x.target_id}</Link></> : "–"],
          ["IP адрес", x.ip ?? "–"],
          ["Устройство", x.user_agent ?? "–"],
          ["Заявка (request id)", <code key="rq">{x.request_id}</code>],
          ["Сесия", x.session_ref ?? "–"],
          ["Хеш", <code key="h" className="break-all">{x.hash}</code>],
        ];
        return (
          <>
            <p className="mb-3"><Link href="/admin/zhurnal/" className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">← Към журнала</Link></p>
            <AdminHead title={auditActionLabel(x.action)} intro={<>Запис №{x.id} · <code>{x.action}</code></>} />
            <div className="grid gap-6 xl:grid-cols-2">
              <dl className="card grid grid-cols-[minmax(120px,auto)_1fr] gap-x-4 gap-y-2 text-sm">
                {meta.map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold text-muted">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
              </dl>
              <section className="card" aria-labelledby="dt">
                <h2 id="dt" className="mb-4 text-lg font-bold">{isDiff ? "Променени полета" : "Записани данни"}</h2>
                {entries.length === 0 ? <p className="text-muted">Няма допълнителни данни.</p> : isDiff ? (
                  <table className="w-full text-left text-sm">
                    <thead><tr className="text-muted"><th className="py-1 pr-3">Поле</th><th className="pr-3">Беше</th><th>Стана</th></tr></thead>
                    <tbody>
                      {entries.map(([k, v]) => {
                        const dd = v as { from: unknown; to: unknown };
                        return <tr key={k} className="border-t border-lavender-100 align-top"><td className="py-2 pr-3 font-semibold">{k}</td><td className="pr-3 text-danger line-through decoration-1">{show(dd.from)}</td><td className="text-mint-800">{show(dd.to)}</td></tr>;
                      })}
                    </tbody>
                  </table>
                ) : (
                  <dl className="grid grid-cols-[minmax(120px,auto)_1fr] gap-x-4 gap-y-2 text-sm">
                    {entries.map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold">{k}</dt><dd className="min-w-0 break-words">{show(v)}</dd></div>)}
                  </dl>
                )}
                <p className="mt-4 text-xs text-muted">Пароли, кодове и токени никога не се записват; имейли и телефони се пазят маскирани.</p>
              </section>
            </div>
          </>
        );
      }}
    </Load>
  );
}
