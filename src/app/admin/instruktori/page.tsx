import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { AdminHead } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/request";

export const metadata = { title: "Инструктори" };

const FIELDS: FieldDef[] = [
  { name: "name", label: "Име", type: "text", required: true, maxLength: 80 },
  { name: "styles", label: "Стилове", type: "list", hint: "Разделете със запетая: латино, зумба, хип-хоп" },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "photo", label: "Снимка", type: "image" },
  { name: "bio", label: "Кратко представяне", type: "textarea", maxLength: 2000 },
  { name: "active", label: "Показва се на сайта", type: "checkbox" },
];

export default async function InstructorsAdmin() {
  await requireAdmin("/admin/instruktori");
  const rows = await db()<Record<string, unknown>[]>`select * from app.instructors order by sort, name`;
  return (
    <>
      <AdminHead title="Инструктори" intro="Екипът, който се показва на сайта и в графика." />
      <EntityEditor entity="instructors" rows={rows} fields={FIELDS} addLabel="Нов инструктор" title={(r) => String(r.name)}
        summary={(r) => <>{Array.isArray(r.styles) ? r.styles.join(", ") : ""}{r.photo_path ? " · 📷" : ""}</>} />
    </>
  );
}
