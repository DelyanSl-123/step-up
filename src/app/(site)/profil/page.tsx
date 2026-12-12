import type { Metadata } from "next";
import Link from "next/link";
import { BookingList } from "@/components/account/BookingList";
import { Icon } from "@/components/ui/Icon";
import { myMemberships } from "@/lib/booking/memberships";
import { myBookings } from "@/lib/booking/service";
import { db } from "@/lib/db";
import { fmtShortDate } from "@/lib/format";
import { requireUser } from "@/lib/request";

export const metadata: Metadata = { title: "Моят профил", robots: { index: false } };

export default async function AccountHome({ searchParams }: { searchParams: Promise<{ welcome?: string; denied?: string }> }) {
  const sp = await searchParams;
  const { user } = await requireUser("/profil");
  const sql = db();
  const [{ upcoming }, cards] = await Promise.all([myBookings(sql, user.id), myMemberships(sql, user.id)]);
  const active = cards.filter((c) => c.status === "active");
  const requested = cards.filter((c) => c.status === "requested");
  return (
    <div className="grid gap-10 lg:grid-cols-[1.6fr_1fr]">
      <div>
        {sp.welcome && <p role="status" className="mb-6 rounded-[var(--radius-md)] bg-mint-100 p-4 font-semibold text-mint-900">Профилът е създаден! Избери първия си клас – той е безплатен.</p>}
        {sp.denied && <p role="alert" className="mb-6 rounded-[var(--radius-md)] bg-danger-bg p-4 font-semibold text-danger">Нямате достъп до тази страница.</p>}
        <div className="mb-4 flex items-end justify-between gap-3">
          <h1 className="text-[28px] font-bold">Предстоящи часове</h1>
          <Link href="/grafik" className="btn-primary btn-sm">Запиши се <Icon name="arrow" size={16} /></Link>
        </div>
        <BookingList items={upcoming} cancellable empty="Нямате предстоящи часове. Разгледай графика и запази място!" />
      </div>
      <aside className="grid content-start gap-4">
        <h2 className="text-2xl font-bold">Моите карти</h2>
        {active.length === 0 && requested.length === 0 && (
          <div className="card">
            <p className="text-muted">Нямате активна карта. С карта посещението излиза по-евтино.</p>
            <Link href="/tseni" className="btn-dark btn-sm mt-4">Виж картите</Link>
          </div>
        )}
        {active.map((c) => (
          <div key={c.id} className="rounded-[var(--radius-md)] bg-plum-900 p-6 text-white shadow-card">
            <p className="eyebrow text-mint-300">Активна</p>
            <p className="mt-1 font-display text-2xl font-bold">{c.plan_name}</p>
            <p className="mt-3 font-display text-4xl font-bold text-mint-300">
              {c.visits_total === null ? "∞" : c.visits_total - c.visits_used}
              <span className="ml-2 font-sans text-base font-medium text-lavender-200">{c.visits_total === null ? "посещения" : `от ${c.visits_total} остават`}</span>
            </p>
            <p className="mt-2 text-sm text-lavender-200">Валидна до {c.ends_on ? fmtShortDate(c.ends_on) : "—"}</p>
          </div>
        ))}
        {requested.map((c) => (
          <div key={c.id} className="card border-dashed">
            <p className="chip bg-warn-bg text-ink">Чака плащане</p>
            <p className="mt-2 font-display text-xl font-bold text-plum-900">{c.plan_name}</p>
            <p className="mt-1 text-sm text-muted">Платете на рецепцията и ще я активираме.</p>
          </div>
        ))}
      </aside>
    </div>
  );
}
