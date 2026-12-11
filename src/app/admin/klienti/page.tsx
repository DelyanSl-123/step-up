import Link from "next/link";
import { AdminHead, AInput, Empty, Pager } from "@/components/admin/ui";
import { listCustomers } from "@/lib/admin/queries";
import { db } from "@/lib/db";
import { fmtShortDate } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Клиенти" };

export default async function CustomersAdmin({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdmin("/admin/klienti");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total, pageSize } = await listCustomers(db(), sp.q, page);
  return (
    <>
      <AdminHead title="Клиенти" intro={`${total} профила.`} />
      <form className="card mb-6 flex flex-wrap items-end gap-3" role="search" aria-label="Търсене на клиент">
        <div className="min-w-60 flex-1"><AInput id="c-q" name="q" label="Търси" defaultValue={sp.q} placeholder="име, имейл или телефон" maxLength={100} /></div>
        <button className="btn-dark btn-sm" type="submit">Търси</button>
      </form>
      {rows.length === 0 ? <Empty>Няма намерени клиенти.</Empty> : (
        <div className="table-x card p-0">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead><tr className="text-muted"><th className="px-5 py-3">Име</th><th className="pr-4">Контакт</th><th className="pr-4">Резервации</th><th className="pr-4">Активни карти</th><th className="pr-4">Регистриран</th><th className="pr-5">2FA</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t border-lavender-100">
                  <td className="px-5 py-3"><Link href={`/admin/klienti/${c.id}`} className="font-semibold text-plum-900 hover:underline">{c.full_name}</Link>{c.role === "admin" && <span className="chip ml-2 bg-plum-900 text-white">админ</span>}</td>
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
      <Pager page={page} total={total} pageSize={pageSize} href={(p) => `?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`} />
    </>
  );
}
