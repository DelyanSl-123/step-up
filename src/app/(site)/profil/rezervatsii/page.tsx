import type { Metadata } from "next";
import { BookingList } from "@/components/account/BookingList";
import { myBookings } from "@/lib/booking/service";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/request";

export const metadata: Metadata = { title: "Резервации", robots: { index: false } };

export default async function BookingsPage() {
  const { user } = await requireUser("/profil/rezervatsii");
  const { upcoming, history } = await myBookings(db(), user.id);
  const attended = history.filter((h) => h.status === "attended").length;
  return (
    <div className="grid gap-12">
      <section aria-labelledby="up">
        <h1 id="up" className="mb-4 text-[28px] font-bold">Предстоящи</h1>
        <BookingList items={upcoming} cancellable empty="Нямате предстоящи резервации." />
      </section>
      <section aria-labelledby="hist">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <h2 id="hist" className="text-2xl font-bold">История</h2>
          <p className="text-sm text-muted">Посетени часове: <strong className="text-plum-900">{attended}</strong></p>
        </div>
        <BookingList items={history} cancellable={false} empty="Тук ще виждате посетените и отказаните часове." />
      </section>
    </div>
  );
}
