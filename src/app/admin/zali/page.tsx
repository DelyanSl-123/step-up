import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { AdminHead } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { fmtEur } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Зали" };

const FIELDS: FieldDef[] = [
  { name: "name", label: "Име", type: "text", required: true, maxLength: 80 },
  { name: "capacity", label: "Места (най-много хора)", type: "number", required: true, min: 1, max: 500 },
  { name: "area_m2", label: "Площ (м²)", type: "number", min: 5, max: 2000 },
  { name: "hourly_price_cents", label: "Цена за наем на час (€)", type: "eur", hint: "Празно = не се отдава под наем." },
  { name: "equipment", label: "Оборудване", type: "list", hint: "Разделете със запетая: огледала, тонколони, постелки" },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "description", label: "Описание", type: "textarea", maxLength: 1000 },
  { name: "active", label: "Активна", type: "checkbox" },
];

export default async function RoomsAdmin() {
  await requireAdmin("/admin/zali");
  const rows = await db()<Record<string, unknown>[]>`select * from app.rooms order by sort, name`;
  return (
    <>
      <AdminHead title="Зали" intro="Залите, в които се провеждат часове. Капацитетът на залата е горната граница за местата в един час." />
      <EntityEditor entity="rooms" rows={rows} fields={FIELDS} addLabel="Нова зала" title={(r) => String(r.name)}
        summary={(r) => <>{String(r.capacity)} места{typeof r.hourly_price_cents === "number" ? ` · ${fmtEur(r.hourly_price_cents)}/час` : ""}</>} />
    </>
  );
}
