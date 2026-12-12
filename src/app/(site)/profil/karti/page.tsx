import type { Metadata } from "next";
import Link from "next/link";
import { myMemberships } from "@/lib/booking/memberships";
import { db } from "@/lib/db";
import { fmtEur, fmtShortDate } from "@/lib/format";
import { requireUser } from "@/lib/request";

export const metadata: Metadata = { title: "Карти", robots: { index: false } };

const STATUS: Record<string, [string, string]> = {
  active: ["Активна", "bg-mint-100 text-mint-900"],
  requested: ["Чака плащане", "bg-warn-bg text-ink"],
  expired: ["Изтекла", "bg-lavender-100 text-muted"],
  cancelled: ["Анулирана", "bg-danger-bg text-danger"],
};

export default async function CardsPage() {
  const { user } = await requireUser("/profil/karti");
  const cards = await myMemberships(db(), user.id);
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[28px] font-bold">Карти и абонаменти</h1>
        <Link href="/tseni" className="btn-dark btn-sm">Заяви нова карта</Link>
      </div>
      {cards.length === 0 ? (
        <p className="card text-muted">Все още нямате карти.</p>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-md)] bg-white shadow-card">
          <table className="table-x min-w-[640px]">
            <caption className="sr-only">Вашите карти</caption>
            <thead><tr><th scope="col">Карта</th><th scope="col">Статус</th><th scope="col">Посещения</th><th scope="col">Валидност</th><th scope="col">Цена</th></tr></thead>
            <tbody>
              {cards.map((c) => (
                <tr key={c.id}>
                  <td className="font-semibold">{c.plan_name}</td>
                  <td><span className={`chip ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span></td>
                  <td>{c.visits_total === null ? "Неограничени" : `${c.visits_used} от ${c.visits_total}`}</td>
                  <td>{c.starts_on && c.ends_on ? `${fmtShortDate(c.starts_on)} – ${fmtShortDate(c.ends_on)}` : "—"}</td>
                  <td>{fmtEur(c.price_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
