import Link from "next/link";
import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { AdminHead } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { fmtEur, fmtShortDate, fmtTime } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Събития" };

const FIELDS: FieldDef[] = [
  { name: "title", label: "Заглавие", type: "text", required: true, maxLength: 120 },
  { name: "slug", label: "Адрес (slug)", type: "text", maxLength: 80, hint: "Празно = създава се от заглавието." },
  { name: "price_cents", label: "Цена (€)", type: "eur", hint: "Празно = безплатно / с карта." },
  { name: "image", label: "Корица", type: "image" },
  { name: "description", label: "Описание", type: "textarea", maxLength: 4000 },
  { name: "published", label: "Публикувано", type: "checkbox" },
];

export default async function EventsAdmin() {
  await requireAdmin("/admin/sabitiya");
  const rows = await db()<Record<string, unknown>[]>`
    select e.*, s.starts_at as next_at, s.id as next_session
    from app.events e
    left join lateral (select id, starts_at from app.class_sessions cs where cs.event_id = e.id and cs.status = 'scheduled' and cs.starts_at > now() order by starts_at limit 1) s on true
    order by s.starts_at nulls last, e.created_at desc`;
  return (
    <>
      <AdminHead
        title="Събития"
        intro="Уъркшопи, партита и шоута. След като създадете събитието, добавете датата му от „График“ (изберете „Събитие: …“)."
        actions={<Link href="/admin/grafik#nov" className="btn-outline btn-sm">Добави дата в графика</Link>}
      />
      <EntityEditor entity="events" rows={rows} fields={FIELDS} addLabel="Ново събитие" title={(r) => String(r.title)}
        summary={(r) => (
          <>
            {r.next_at ? <span className="chip bg-mint-100 text-mint-900">{fmtShortDate(r.next_at as Date)} · {fmtTime(r.next_at as Date)}</span> : <span className="chip bg-warn-bg text-ink">Без дата</span>}
            {typeof r.price_cents === "number" && <span>{fmtEur(r.price_cents)}</span>}
          </>
        )} />
    </>
  );
}
