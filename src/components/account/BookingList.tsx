import { cancelBookingAction } from "@/app/actions/booking";
import { ActionButton } from "@/components/ui/ActionButton";
import type { MyBooking } from "@/lib/booking/service";
import { FREE_CANCEL_HOURS } from "@/lib/booking/service";
import { fmtDate, fmtTime, requestNow } from "@/lib/format";

const STATUS: Record<string, [string, string]> = {
  confirmed: ["Записан/а", "bg-mint-100 text-mint-900"],
  waitlisted: ["В чакащи", "bg-lavender-100 text-plum-800"],
  cancelled: ["Отказана", "bg-danger-bg text-danger"],
  attended: ["Посетен", "bg-mint-100 text-mint-900"],
  no_show: ["Неявяване", "bg-warn-bg text-ink"],
};

export function BookingList({ items, cancellable, empty }: { items: MyBooking[]; cancellable: boolean; empty: string }) {
  if (!items.length) return <p className="card text-muted">{empty}</p>;
  return (
    <ul className="grid gap-3">
      {items.map((b) => {
        const [label, cls] = STATUS[b.status] ?? [b.status, "bg-lavender-100"];
        const late = new Date(b.starts_at).getTime() - requestNow() < FREE_CANCEL_HOURS * 3_600_000;
        return (
          <li key={b.id} className="card flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-mint-800 first-letter:uppercase">{fmtDate(b.starts_at)} · {fmtTime(b.starts_at)}</p>
              <h3 className="text-lg font-bold">{b.title}</h3>
              <p className="text-sm text-muted">
                {[b.instructor_name, b.room_name].filter(Boolean).join(" · ")}
                {b.membership_name && <> · карта: {b.membership_name}</>}
                {b.session_status === "cancelled" && <> · <strong className="text-danger">часът е отменен</strong></>}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className={`chip ${cls}`}>{label}{b.status === "waitlisted" && b.position ? ` №${b.position}` : ""}</span>
              {cancellable && ["confirmed", "waitlisted"].includes(b.status) && (
                <ActionButton
                  action={cancelBookingAction}
                  fields={{ bookingId: b.id }}
                  label={b.status === "waitlisted" ? "Излез от чакащи" : "Откажи"}
                  pendingLabel="Отказване…"
                  className="btn-outline btn-sm"
                  confirmText={b.status === "confirmed" && late ? `До началото остават по-малко от ${FREE_CANCEL_HOURS} часа – посещението ще се отчете. Да откажем ли?` : "Да откажем ли резервацията?"}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
