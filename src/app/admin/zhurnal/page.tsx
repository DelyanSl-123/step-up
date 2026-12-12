import Link from "next/link";
import { verifyAuditAction } from "@/app/actions/admin";
import { AdminHead, AInput, ASelect, Empty, Pager } from "@/components/admin/ui";
import { StateForm } from "@/components/ui/StateForm";
import { listAudit } from "@/lib/admin/queries";
import { auditActionLabel } from "@/lib/audit-labels";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Журнал на действията" };

type SP = { ot?: string; do?: string; actor?: string; action?: string; result?: string; target?: string; page?: string };
const RESULT: Record<string, [string, string]> = {
  success: ["успех", "bg-mint-100 text-mint-900"],
  failure: ["неуспех", "bg-warn-bg text-ink"],
  blocked: ["блокирано", "bg-danger-bg text-danger"],
};

export default async function AuditAdmin({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin("/admin/zhurnal");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filter = { from: sp.ot, to: sp.do, actor: sp.actor, action: sp.action, result: sp.result, target: sp.target, page };
  const { rows, total, pageSize } = await listAudit(db(), filter);
  const params = Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "page")) as Record<string, string>;
  return (
    <>
      <AdminHead
        title="Журнал на действията"
        intro="Всяка стъпка при вход, всяка промяна на данни и всяко админ действие. Записите не могат да се променят; веригата от хешове показва, ако някой ги е пипал."
        actions={<a className="btn-outline btn-sm" href={`/admin/zhurnal/export?${new URLSearchParams(params)}`} download>Изтегли CSV</a>}
      />
      <section className="card mb-6" aria-label="Проверка на журнала">
        <StateForm action={verifyAuditAction} submitLabel="Провери целостта" submitClass="btn-dark btn-sm" className="flex flex-wrap items-center gap-4">
          <p className="text-sm text-muted">Преизчислява хешовете на всички записи.</p>
        </StateForm>
      </section>
      <form className="card mb-6 grid gap-4 md:grid-cols-3 xl:grid-cols-6 xl:items-end" role="search" aria-label="Филтър на журнала">
        <AInput id="a-from" name="ot" label="От" type="date" defaultValue={sp.ot} />
        <AInput id="a-to" name="do" label="До" type="date" defaultValue={sp.do} />
        <AInput id="a-actor" name="actor" label="Потребител" defaultValue={sp.actor} placeholder="име или имейл" maxLength={100} />
        <AInput id="a-action" name="action" label="Действие" defaultValue={sp.action} placeholder="напр. auth.login" maxLength={80} />
        <ASelect id="a-res" name="result" label="Резултат" defaultValue={sp.result ?? ""} options={[["", "Всички"], ["success", "Успех"], ["failure", "Неуспех"], ["blocked", "Блокирано"]]} />
        <div className="flex gap-2">
          {sp.target && <input type="hidden" name="target" value={sp.target} />}
          <button className="btn-dark btn-sm" type="submit">Филтрирай</button>
          <Link className="btn-ghost btn-sm" href="/admin/zhurnal">Изчисти</Link>
        </div>
      </form>
      {sp.target && <p className="mb-4 text-sm">Само записи за обект <code className="rounded bg-lavender-100 px-1">{sp.target}</code>.</p>}
      {rows.length === 0 ? <Empty>Няма записи по тези критерии.</Empty> : (
        <div className="table-x card p-0">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead><tr className="text-muted"><th className="px-5 py-3">№</th><th className="pr-4">Кога</th><th className="pr-4">Кой</th><th className="pr-4">Действие</th><th className="pr-4">Резултат</th><th className="pr-5">Обект</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const [rl, rc] = RESULT[r.result] ?? [r.result, ""];
                return (
                  <tr key={r.id} className="border-t border-lavender-100">
                    <td className="px-5 py-2"><Link href={`/admin/zhurnal/${r.id}`} className="font-semibold text-plum-800 underline-offset-4 hover:underline" aria-label={`Запис ${r.id}`}>{r.id}</Link></td>
                    <td className="pr-4 whitespace-nowrap">{fmtDateTime(r.at)}</td>
                    <td className="pr-4">{r.actor_name ?? <span className="text-muted">{r.actor_type === "guest" ? "гост" : r.actor_type === "system" ? "система" : r.actor_type}</span>}</td>
                    <td className="pr-4"><Link href={`/admin/zhurnal/${r.id}`} className="hover:underline">{auditActionLabel(r.action)}</Link>{r.reason && <span className="text-muted"> · {r.reason}</span>}</td>
                    <td className="pr-4"><span className={`chip ${rc}`}>{rl}</span></td>
                    <td className="pr-5 text-muted">{r.target_type ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} total={total} pageSize={pageSize} href={(p) => `?${new URLSearchParams({ ...params, page: String(p) })}`} />
    </>
  );
}
