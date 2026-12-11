import Link from "next/link";
import { adminCancelBookingAction } from "@/app/actions/admin";
import { AdminHead, AInput, ASelect, Empty, Pager, StatusChip } from "@/components/admin/ui";
import { ActionButton } from "@/components/ui/ActionButton";
import { listBookings } from "@/lib/admin/queries";
import { db } from "@/lib/db";
import { fmtShortDate, fmtTime, requestNow } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Резервации" };

type SP = { ot?: string; do?: string; status?: string; q?: string; page?: string };

export default async function BookingsAdmin({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin("/admin/rezervatsii");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total, pageSize } = await listBookings(db(), { from: sp.ot, to: sp.do, status: sp.status, q: sp.q, page });
  const now = requestNow();
  const qs = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v)), page: String(p) })}`;
  return (
    <>
      <AdminHead title="Резервации" intro="Всички записвания с филтри. Отказ от админ винаги връща посещението в картата." />
      <form className="card mb-6 grid gap-4 md:grid-cols-5 md:items-end" role="search" aria-label="Филтър на резервациите">
        <AInput id="f-q" name="q" label="Клиент" defaultValue={sp.q} placeholder="име или имейл" maxLength={100} />
        <AInput id="f-from" name="ot" label="От дата" type="date" defaultValue={sp.ot} />
        <AInput id="f-to" name="do" label="До дата" type="date" defaultValue={sp.do} />
        <ASelect id="f-st" name="status" label="Статус" defaultValue={sp.status ?? ""} options={[["", "Всички"], ["confirmed", "Записани"], ["waitlisted", "Чакащи"], ["cancelled", "Отказани"], ["attended", "Дошли"], ["no_show", "Не дошли"]]} />
        <div className="flex gap-2"><button className="btn-dark btn-sm" type="submit">Филтрирай</button><Link className="btn-ghost btn-sm" href="/admin/rezervatsii">Изчисти</Link></div>
      </form>
      {rows.length === 0 ? <Empty>Няма резервации по тези критерии.</Empty> : (
        <div className="table-x card p-0">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead><tr className="text-muted"><th className="px-5 py-3">Час</th><th className="pr-4">Клас</th><th className="pr-4">Клиент</th><th className="pr-4">Карта</th><th className="pr-4">Статус</th><th><span className="sr-only">Действие</span></th></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-t border-lavender-100">
                  <td className="px-5 py-3 whitespace-nowrap">{fmtShortDate(b.starts_at)} · {fmtTime(b.starts_at)}</td>
                  <td className="pr-4"><Link href={`/admin/grafik/${b.session_id}`} className="font-semibold hover:underline">{b.title}</Link></td>
                  <td className="pr-4"><Link href={`/admin/klienti/${b.user_id}`} className="hover:underline">{b.full_name}</Link><br /><span className="text-muted">{b.email}</span></td>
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
      <Pager page={page} total={total} pageSize={pageSize} href={qs} />
    </>
  );
}
