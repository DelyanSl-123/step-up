import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { AdminHead } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { CATEGORY_LABEL, LEVEL_LABEL } from "@/lib/format";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Класове" };

const FIELDS: FieldDef[] = [
  { name: "name", label: "Име", type: "text", required: true, maxLength: 80 },
  { name: "slug", label: "Адрес (slug)", type: "text", maxLength: 60, hint: "Празно = създава се от името (латиница)." },
  { name: "category", label: "Категория", type: "select", options: Object.entries(CATEGORY_LABEL) },
  { name: "level", label: "Ниво", type: "select", options: Object.entries(LEVEL_LABEL) },
  { name: "duration_min", label: "Обичайна продължителност (мин.)", type: "number", required: true, min: 15, max: 480, initial: "60" },
  { name: "color", label: "Цвят в графика", type: "select", options: [["lavender", "Лавандула"], ["green", "Зелен"], ["purple", "Лилав"], ["mint", "Мента"]] },
  { name: "image", label: "Снимка", type: "image" },
  { name: "description", label: "Описание", type: "textarea", maxLength: 2000 },
  { name: "active", label: "Активен", type: "checkbox" },
];

export default async function ClassTypesAdmin() {
  await requireAdmin("/admin/klasove");
  const rows = await db()<Record<string, unknown>[]>`select * from app.class_types order by category, name`;
  return (
    <>
      <AdminHead title="Класове" intro="Видовете часове: танци, фитнес, деца и др. Конкретните дати се добавят от „График“." />
      <EntityEditor entity="class_types" rows={rows} fields={FIELDS} addLabel="Нов клас" title={(r) => String(r.name)}
        summary={(r) => <>{CATEGORY_LABEL[String(r.category)] ?? ""} · {LEVEL_LABEL[String(r.level)] ?? ""} · {String(r.duration_min)} мин.</>} />
    </>
  );
}
