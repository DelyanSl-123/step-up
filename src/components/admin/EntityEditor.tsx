"use client";
import { deleteEntityAction, saveEntityAction } from "@/lib/actions/admin";
import { ActionButton } from "@/components/ui/ActionButton";
import { StateForm } from "@/components/ui/StateForm";
import type { Entity } from "@/lib/admin/entities";
import { mediaUrl } from "@/lib/config";
import { ACheck, AInput, ASelect, ATextarea, centsToEur } from "./ui";

export type FieldDef =
  | { name: string; label: string; type: "text" | "number" | "eur" | "list"; hint?: string; required?: boolean; initial?: string; min?: number; max?: number; maxLength?: number }
  | { name: string; label: string; type: "textarea"; hint?: string; maxLength?: number }
  | { name: string; label: string; type: "select"; options: readonly (readonly [string, string])[]; hint?: string }
  | { name: string; label: string; type: "checkbox" }
  | { name: string; label: string; type: "image"; hint?: string };

type Row = Record<string, unknown>;

function valueOf(f: FieldDef, row: Row | null): string {
  if (!row && "initial" in f && f.initial !== undefined) return f.initial;
  const v = row?.[f.name];
  if (f.type === "eur") return centsToEur(v);
  if (f.type === "list") return Array.isArray(v) ? v.join(", ") : "";
  return v == null ? "" : String(v);
}

/** One create/edit form for a catalogue row, built from a field list. */
export function EntityForm({ entity, row, fields, submitLabel }: { entity: Entity; row: Row | null; fields: FieldDef[]; submitLabel?: string }) {
  const p = `${entity}-${row?.id ?? "new"}`;
  return (
    <StateForm action={saveEntityAction} submitLabel={submitLabel ?? (row ? "Запази" : "Добави")} resetOnSuccess={!row} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="_entity" value={entity} />
      {row && <input type="hidden" name="_id" value={String(row.id)} />}
      {fields.map((f) => {
        const id = `${p}-${f.name}`;
        switch (f.type) {
          case "textarea":
            return <ATextarea key={f.name} id={id} name={f.name} label={f.label} hint={f.hint} defaultValue={valueOf(f, row)} maxLength={f.maxLength ?? 4000} />;
          case "select":
            return <ASelect key={f.name} id={id} name={f.name} label={f.label} hint={f.hint} options={f.options} defaultValue={valueOf(f, row) || f.options[0]?.[0]} />;
          case "checkbox":
            return <ACheck key={f.name} id={id} name={f.name} label={f.label} defaultChecked={row ? row[f.name] === true : true} />;
          case "image": {
            const current = row ? (row.photo_path ?? row.image_path) : null;
            const url = typeof current === "string" ? mediaUrl(current) : null;
            return (
              <div key={f.name} className="flex items-end gap-3">
                {url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={url} alt="" width={64} height={64} className="size-16 shrink-0 rounded-[var(--radius-sm)] object-cover" />
                )}
                {typeof current === "string" && <input type="hidden" name="_old_image" value={current} />}
                <div className="flex-1">
                  <AInput id={id} name="image" label={url ? `${f.label} (нова)` : f.label} hint={f.hint ?? "JPG, PNG, WebP или AVIF, до 5 MB."} type="file" accept="image/jpeg,image/png,image/webp,image/avif" />
                </div>
              </div>
            );
          }
          default:
            return (
              <AInput
                key={f.name}
                id={id}
                name={f.name}
                label={f.label}
                hint={f.hint}
                defaultValue={valueOf(f, row)}
                required={f.required}
                type={f.type === "number" ? "number" : "text"}
                inputMode={f.type === "eur" ? "decimal" : undefined}
                min={f.min}
                max={f.max}
                maxLength={f.maxLength ?? 200}
              />
            );
        }
      })}
    </StateForm>
  );
}

export function DeleteButton({ entity, id, what }: { entity: Entity; id: string; what: string }) {
  return (
    <ActionButton
      action={deleteEntityAction}
      fields={{ _entity: entity, _id: id }}
      label="Изтрий"
      pendingLabel="Изтриване…"
      className="btn-ghost btn-sm text-danger"
      confirmText={`Да изтрием ли „${what}“? Това не може да се върне.`}
    />
  );
}

/** List of rows, each expandable into its edit form, plus an "add" form on top. */
export function EntityEditor({
  entity, rows, fields, title, summary, addLabel,
}: {
  entity: Entity;
  rows: Row[];
  fields: FieldDef[];
  title: (r: Row) => string;
  summary?: (r: Row) => React.ReactNode;
  addLabel: string;
}) {
  return (
    <div className="grid gap-6">
      <details className="card p-0" open={rows.length === 0}>
        <summary className="flex min-h-14 cursor-pointer items-center px-6 font-bold text-plum-900">＋ {addLabel}</summary>
        <div className="border-t border-lavender-100 p-6"><EntityForm entity={entity} row={null} fields={fields} /></div>
      </details>
      <ul className="grid gap-3">
        {rows.map((r) => (
          <li key={String(r.id)}>
            <details className="card p-0">
              <summary className="flex min-h-16 cursor-pointer flex-wrap items-center justify-between gap-3 px-6 py-3">
                <span className="font-bold text-plum-900">{title(r)}</span>
                <span className="flex flex-wrap items-center gap-2 text-sm text-muted">
                  {summary?.(r)}
                  {(r.active === false || r.published === false) && <span className="chip bg-lavender-100 text-muted">Скрит</span>}
                </span>
              </summary>
              <div className="grid gap-4 border-t border-lavender-100 p-6">
                <EntityForm entity={entity} row={r} fields={fields} />
                <div className="border-t border-lavender-100 pt-3"><DeleteButton entity={entity} id={String(r.id)} what={title(r)} /></div>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
