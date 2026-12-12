import Link from "next/link";
import { BarChart } from "@/components/admin/BarChart";
import { AdminHead, Stat } from "@/components/admin/ui";
import { reports } from "@/lib/admin/queries";
import { db } from "@/lib/db";
import { fmtEur, fmtShortDate } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Отчети" };

const RANGES = [[4, "4 седмици"], [12, "12 седмици"], [26, "6 месеца"], [52, "1 година"]] as const;
const pct = (v: number) => `${Math.round(v)}%`;

export default async function ReportsAdmin({ searchParams }: { searchParams: Promise<{ sedmitsi?: string }> }) {
  await requireAdmin("/admin/otcheti");
  const sp = await searchParams;
  const weeks = RANGES.find(([w]) => String(w) === sp.sedmitsi)?.[0] ?? 12;
  const r = await reports(db(), weeks);
  const fill = r.byClass.reduce((a, c) => ({ s: a.s + c.seats, t: a.t + c.taken }), { s: 0, t: 0 });
  return (
    <>
      <AdminHead title="Отчети" intro="Минали часове в избрания период. „Заети места“ = записани, дошли и неявили се." />
      <nav aria-label="Период" className="mb-6 flex flex-wrap gap-2">
        {RANGES.map(([w, l]) => (
          <Link key={w} href={`?sedmitsi=${w}`} aria-current={w === weeks ? "page" : undefined} className={`chip min-h-11 px-4 ${w === weeks ? "bg-plum-900 text-white" : "bg-lavender-100 text-plum-900"}`}>{l}</Link>
        ))}
      </nav>
      <div className="mb-8 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat tone="plum" label="Заети места" value={r.totals.bookings} />
        <Stat tone="mint" label="Средна запълненост" value={fill.s ? pct((fill.t / fill.s) * 100) : "–"} />
        <Stat label="Различни клиенти" value={r.totals.customers} />
        <Stat label="Продадени карти" value={fmtEur(r.totals.revenue_cents)} note={r.totals.noShowRate == null ? undefined : `${Math.round(r.totals.noShowRate * 100)}% неявили се (от отбелязаните)`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <BarChart title="Заети места по седмици" data={r.weekly.map((w) => ({ label: `седм. ${fmtShortDate(w.week)}`, value: w.bookings, note: `${w.cancelled} отказани` }))} />
        <BarChart title="Приходи от карти по месеци" data={r.cardsSold.map((m) => ({ label: m.month, value: m.revenue_cents, note: `${m.count} карти` }))} format={(v) => fmtEur(v)} />
        <BarChart horizontal title="Запълненост по клас" data={r.byClass.map((c) => ({ label: c.title, value: c.seats ? Math.round((c.taken / c.seats) * 100) : 0, note: `${c.taken}/${c.seats} места, ${c.sessions} часа` }))} format={pct} />
        <BarChart horizontal title="Заети места по инструктор" data={r.byInstructor.map((i) => ({ label: i.name, value: i.taken, note: `${i.sessions} часа` }))} />
        <BarChart title="Запълненост по начален час" data={r.byHour.map((h) => ({ label: `${String(h.hour).padStart(2, "0")}:00`, value: h.seats ? Math.round((h.taken / h.seats) * 100) : 0, note: `${h.taken}/${h.seats}` }))} format={pct} />
      </div>
    </>
  );
}
