import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminHead } from "@/components/admin/ui";
import { auditRow } from "@/lib/admin/queries";
import { auditActionLabel } from "@/lib/audit-labels";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Запис от журнала" };

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export default async function AuditDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/zhurnal/${id}`);
  const r = await auditRow(db(), Number(id));
  if (!r) notFound();
  const entries = Object.entries(r.data ?? {});
  const isDiff = entries.length > 0 && entries.every(([, v]) => v && typeof v === "object" && "from" in (v as object) && "to" in (v as object));
  const meta: [string, React.ReactNode][] = [
    ["Кога", fmtDateTime(r.at)],
    ["Кой", <>{r.actor_name ?? r.actor_type}{r.actor_id && <> · <Link className="underline" href={`/admin/klienti/${r.actor_id}`}>профил</Link></>}</>],
    ["Резултат", r.result + (r.reason ? ` (${r.reason})` : "")],
    ["Обект", r.target_type ? <>{r.target_type} · <Link className="underline" href={`/admin/zhurnal?target=${encodeURIComponent(r.target_id ?? "")}`}>{r.target_id}</Link></> : "–"],
    ["IP адрес", r.ip ?? "–"],
    ["Устройство", r.user_agent ?? "–"],
    ["Заявка (request id)", <code key="rq">{r.request_id}</code>],
    ["Сесия", r.session_ref ?? "–"],
    ["Хеш", <code key="h" className="break-all">{r.hash}</code>],
  ];
  return (
    <>
      <p className="mb-3"><Link href="/admin/zhurnal" className="text-sm font-semibold text-plum-800 underline-offset-4 hover:underline">← Към журнала</Link></p>
      <AdminHead title={auditActionLabel(r.action)} intro={<>Запис №{r.id} · <code>{r.action}</code></>} />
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
                  const d = v as { from: unknown; to: unknown };
                  return <tr key={k} className="border-t border-lavender-100 align-top"><td className="py-2 pr-3 font-semibold">{k}</td><td className="pr-3 text-danger line-through decoration-1">{show(d.from)}</td><td className="text-mint-800">{show(d.to)}</td></tr>;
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
}
