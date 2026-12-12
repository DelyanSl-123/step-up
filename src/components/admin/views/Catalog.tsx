"use client";
import Link from "next/link";
import { EntityEditor, type FieldDef } from "@/components/admin/EntityEditor";
import { Load } from "@/components/admin/data";
import { AdminHead } from "@/components/admin/ui";
import type { Entity } from "@/lib/admin/entities";
import { CATEGORY_LABEL, LEVEL_LABEL, fmtEur, fmtShortDate, fmtTime } from "@/lib/format";
import { useRpc } from "@/lib/live";

type Row = Record<string, unknown>;

export function useAdminList(entity: Entity) {
  return useRpc<Row[]>("admin_list", { p_entity: entity }, `list|${entity}`);
}

const ROOM_FIELDS: FieldDef[] = [
  { name: "name", label: "Име", type: "text", required: true, maxLength: 80 },
  { name: "capacity", label: "Места (най-много хора)", type: "number", required: true, min: 1, max: 500 },
  { name: "area_m2", label: "Площ (м²)", type: "number", min: 5, max: 2000 },
  { name: "hourly_price_cents", label: "Цена за наем на час (€)", type: "eur", hint: "Празно = не се отдава под наем." },
  { name: "equipment", label: "Оборудване", type: "list", hint: "Разделете със запетая: огледала, тонколони, постелки" },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "description", label: "Описание", type: "textarea", maxLength: 1000 },
  { name: "active", label: "Активна", type: "checkbox" },
];

export function RoomsView() {
  const r = useAdminList("rooms");
  return (
    <>
      <AdminHead title="Зали" intro="Залите, в които се провеждат часове. Капацитетът на залата е горната граница за местата в един час." />
      <Load state={r}>
        {(rows) => (
          <EntityEditor entity="rooms" rows={rows} fields={ROOM_FIELDS} addLabel="Нова зала" title={(x) => String(x.name)}
            summary={(x) => <>{String(x.capacity)} места{typeof x.hourly_price_cents === "number" ? ` · ${fmtEur(x.hourly_price_cents)}/час` : ""}</>} />
        )}
      </Load>
    </>
  );
}

const INSTRUCTOR_FIELDS: FieldDef[] = [
  { name: "name", label: "Име", type: "text", required: true, maxLength: 80 },
  { name: "styles", label: "Стилове", type: "list", hint: "Разделете със запетая: латино, зумба, хип-хоп" },
  { name: "sort", label: "Подредба", type: "number", min: -1000, max: 1000 },
  { name: "photo", label: "Снимка", type: "image" },
  { name: "bio", label: "Кратко представяне", type: "textarea", maxLength: 2000 },
  { name: "active", label: "Показва се на сайта", type: "checkbox" },
];

export function InstructorsView() {
  const r = useAdminList("instructors");
  return (
    <>
      <AdminHead title="Инструктори" intro="Екипът, който се показва на сайта и в графика." />
      <Load state={r}>
        {(rows) => (
          <EntityEditor entity="instructors" rows={rows} fields={INSTRUCTOR_FIELDS} addLabel="Нов инструктор" title={(x) => String(x.name)}
            summary={(x) => <>{Array.isArray(x.styles) ? x.styles.join(", ") : ""}{x.photo_path ? " · 📷" : ""}</>} />
        )}
      </Load>
    </>
  );
}

const CLASS_FIELDS: FieldDef[] = [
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

export function ClassTypesView() {
  const r = useAdminList("class_types");
  return (
    <>
      <AdminHead title="Класове" intro="Видовете часове: танци, фитнес, деца и др. Конкретните дати се добавят от „График“." />
      <Load state={r}>
        {(rows) => (
          <EntityEditor entity="class_types" rows={rows} fields={CLASS_FIELDS} addLabel="Нов клас" title={(x) => String(x.name)}
            summary={(x) => <>{CATEGORY_LABEL[String(x.category)] ?? ""} · {LEVEL_LABEL[String(x.level)] ?? ""} · {String(x.duration_min)} мин.</>} />
        )}
      </Load>
    </>
  );
}

const EVENT_FIELDS: FieldDef[] = [
  { name: "title", label: "Заглавие", type: "text", required: true, maxLength: 120 },
  { name: "slug", label: "Адрес (slug)", type: "text", maxLength: 80, hint: "Празно = създава се от заглавието." },
  { name: "price_cents", label: "Цена (€)", type: "eur", hint: "Празно = безплатно / с карта." },
  { name: "image", label: "Корица", type: "image" },
  { name: "description", label: "Описание", type: "textarea", maxLength: 4000 },
  { name: "published", label: "Публикувано", type: "checkbox" },
];

export function EventsView() {
  const r = useAdminList("events");
  return (
    <>
      <AdminHead
        title="Събития"
        intro="Уъркшопи, партита и шоута. След като създадете събитието, добавете датата му от „График“ (изберете „Събитие: …“)."
        actions={<Link href="/admin/grafik/#nov" className="btn-outline btn-sm">Добави дата в графика</Link>}
      />
      <Load state={r}>
        {(rows) => (
          <EntityEditor entity="events" rows={rows} fields={EVENT_FIELDS} addLabel="Ново събитие" title={(x) => String(x.title)}
            summary={(x) => (
              <>
                {typeof x.next_at === "string" ? <span className="chip bg-mint-100 text-mint-900">{fmtShortDate(x.next_at)} · {fmtTime(x.next_at)}</span> : <span className="chip bg-warn-bg text-ink">Без дата</span>}
                {typeof x.price_cents === "number" && <span>{fmtEur(x.price_cents)}</span>}
              </>
            )} />
        )}
      </Load>
    </>
  );
}
