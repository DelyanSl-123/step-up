import type { Sql } from "postgres";
import { z } from "zod";
import { writeAudit, type Ctx } from "@/lib/audit";
import type { Fail } from "@/lib/auth/service";
import { isUuid } from "@/lib/booking/service";
import { pgConstraint, withTx } from "@/lib/db";
import { auditDiff } from "@/lib/security/core";

/**
 * Create / update / delete for the studio's catalogue (rooms, instructors, class
 * types, events, plans, gallery items). Every change is validated here, on the
 * server, and written to the audit log in the same transaction with the changed
 * fields only.
 */

function fail(error: string, message: string, status = 400, field?: string): Fail {
  return { ok: false, error, message, status, field };
}

const text = (min: number, max: number, label: string) =>
  z.string({ error: `${label}: задължително поле.` }).trim()
    .min(min, { error: `${label}: поне ${min} знака.` })
    .max(max, { error: `${label}: най-много ${max} знака.` });
const longText = (max: number) => z.string().trim().max(max, { error: `Текстът е твърде дълъг (най-много ${max} знака).` }).default("");
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const intIn = (min: number, max: number, label: string) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.coerce.number({ error: `${label}: въведете число.` })
    .int({ error: `${label}: цяло число.` })
    .min(min, { error: `${label}: най-малко ${min}.` })
    .max(max, { error: `${label}: най-много ${max}.` }));
const optIntIn = (min: number, max: number, label: string) =>
  z.preprocess((v) => (v === "" || v == null ? null : v), intIn(min, max, label).nullable());
/** "12,50" or "12.50" euro → 1250 cents. Empty → null. */
const eurCents = (label: string, required: boolean) =>
  z.preprocess((v) => {
    if (v === "" || v == null) return required ? undefined : null;
    const n = Number(String(v).replace(",", ".").replace(/\s|€/g, ""));
    return Number.isFinite(n) ? Math.round(n * 100) : NaN;
  }, required
    ? z.number({ error: `${label}: въведете сума.` }).int().min(0, { error: `${label}: не може да е отрицателна.` }).max(10_000_000)
    : z.number({ error: `${label}: въведете сума.` }).int().min(0, { error: `${label}: не може да е отрицателна.` }).max(10_000_000).nullable());
const list = z.preprocess(
  (v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20) : []),
  z.array(z.string().max(60, { error: "Всеки елемент – най-много 60 знака." })),
);
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,80}$/, { error: "Адрес (slug): само малки латински букви, цифри и тирета." });
const optSlug = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), slug.optional());
const sort = z.preprocess((v) => (v === "" || v == null ? 0 : v), intIn(-1000, 1000, "Подредба"));

const LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya",
};
/** Bulgarian → Latin URL slug (official transliteration, simplified). */
export function slugify(value: string): string {
  return value.toLowerCase().split("").map((c) => LATIN[c] ?? c).join("")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "item";
}

export const SCHEMAS = {
  rooms: z.object({
    name: text(2, 80, "Име"),
    description: longText(1000),
    area_m2: optIntIn(5, 2000, "Площ"),
    capacity: intIn(1, 500, "Места"),
    equipment: list,
    hourly_price_cents: eurCents("Цена на час", false),
    active: checkbox,
    sort,
  }),
  instructors: z.object({
    name: text(2, 80, "Име"),
    bio: longText(2000),
    styles: list,
    active: checkbox,
    sort,
  }),
  class_types: z.object({
    name: text(2, 80, "Име"),
    slug: optSlug,
    category: z.enum(["dance", "fitness", "kids", "wellness"], { error: "Изберете категория." }),
    level: z.enum(["all", "beginner", "intermediate", "advanced"], { error: "Изберете ниво." }),
    description: longText(2000),
    duration_min: intIn(15, 480, "Продължителност"),
    color: z.enum(["lavender", "green", "purple", "mint"], { error: "Изберете цвят." }),
    active: checkbox,
  }),
  events: z.object({
    title: text(2, 120, "Заглавие"),
    slug: optSlug,
    description: longText(4000),
    price_cents: eurCents("Цена", false),
    published: checkbox,
  }),
  plans: z.object({
    name: text(2, 80, "Име"),
    kind: z.enum(["single", "pack", "unlimited"], { error: "Изберете вид карта." }),
    visits: optIntIn(1, 500, "Посещения"),
    validity_days: intIn(1, 730, "Валидност"),
    price_cents: eurCents("Цена", true),
    description: longText(500),
    highlight: checkbox,
    active: checkbox,
    sort,
  }).superRefine((p, c) => {
    if (p.kind === "unlimited" && p.visits != null) c.addIssue({ code: "custom", path: ["visits"], message: "Неограничената карта няма брой посещения – оставете полето празно." });
    if (p.kind !== "unlimited" && p.visits == null) c.addIssue({ code: "custom", path: ["visits"], message: "Посещения: въведете брой." });
    if (p.kind === "single" && p.visits !== 1) c.addIssue({ code: "custom", path: ["visits"], message: "Единичното посещение е 1." });
  }),
  gallery_items: z.object({
    alt: text(3, 200, "Описание на снимката"),
    category: z.enum(["dance", "fitness", "kids", "events", "studio"], { error: "Изберете категория." }),
    published: checkbox,
    sort,
  }),
} as const;

export type Entity = keyof typeof SCHEMAS;
export type EntityInput<E extends Entity> = z.infer<(typeof SCHEMAS)[E]>;

const TARGET: Record<Entity, string> = {
  rooms: "room", instructors: "instructor", class_types: "class_type", events: "event", plans: "plan", gallery_items: "gallery_item",
};
const TITLE_FIELD: Partial<Record<Entity, "name" | "title">> = { class_types: "name", events: "title" };

export function parseEntity<E extends Entity>(entity: E, raw: Record<string, unknown>): { ok: true; data: EntityInput<E> } | Fail {
  const r = SCHEMAS[entity].safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    return fail("validation", issue.message, 400, String(issue.path[0] ?? ""));
  }
  return { ok: true, data: r.data as EntityInput<E> };
}

function forAudit(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === "created_at" || k === "id") continue;
    out[k] = v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join(", ") : v;
  }
  return out;
}

function mapError(e: unknown, entity: Entity): Fail {
  const c = pgConstraint(e);
  if (c?.endsWith("_slug_key")) return fail("slug_taken", "Този адрес (slug) вече се използва. Изберете друг.", 409, "slug");
  if (c?.endsWith("_fkey")) {
    const what = entity === "rooms" ? "залата" : entity === "class_types" ? "класът" : entity === "plans" ? "картата" : "записът";
    return fail("in_use", `Не може да се изтрие – ${what} се използва в графика или в карти. Вместо това го направете неактивен.`, 409);
  }
  if (c?.endsWith("_check")) return fail("validation", "Някоя от стойностите е извън позволеното.", 400);
  throw e;
}

/** Create (id null) or update a catalogue row. `extra` holds server-set columns such as image paths. */
export async function saveEntity<E extends Entity>(
  sql: Sql,
  ctx: Ctx,
  entity: E,
  id: unknown,
  raw: Record<string, unknown>,
  extra: Record<string, string | number | null> = {},
): Promise<{ ok: true; id: string } | Fail> {
  if (id != null && id !== "" && !isUuid(id)) return fail("not_found", "Записът не е намерен.", 404);
  const parsed = parseEntity(entity, raw);
  if (!parsed.ok) return parsed;
  const data: Record<string, unknown> = { ...parsed.data, ...extra };
  const titleField = TITLE_FIELD[entity];
  if (titleField && "slug" in SCHEMAS[entity].shape && !data.slug) data.slug = slugify(String(data[titleField]));
  try {
    return await withTx(sql, async (tx) => {
      if (!id) {
        const [row] = await tx<Record<string, unknown>[]>`insert into ${tx(entity)} ${tx(data)} returning *`;
        await writeAudit(tx, ctx, { action: `${TARGET[entity]}.create`, targetType: TARGET[entity], targetId: String(row.id), data: forAudit(row) });
        return { ok: true as const, id: String(row.id) };
      }
      const [before] = await tx<Record<string, unknown>[]>`select * from ${tx(entity)} where id = ${id as string} for update`;
      if (!before) return fail("not_found", "Записът не е намерен.", 404);
      const [after] = await tx<Record<string, unknown>[]>`update ${tx(entity)} set ${tx(data)} where id = ${id as string} returning *`;
      const diff = auditDiff(forAudit(before), forAudit(after));
      if (Object.keys(diff).length) {
        await writeAudit(tx, ctx, { action: `${TARGET[entity]}.update`, targetType: TARGET[entity], targetId: id as string, data: diff });
      }
      return { ok: true as const, id: id as string };
    });
  } catch (e) {
    return mapError(e, entity);
  }
}

/** Deletes a row. Returns the removed row so the caller can clean up stored files. */
export async function deleteEntity(sql: Sql, ctx: Ctx, entity: Entity, id: unknown): Promise<{ ok: true; row: Record<string, unknown> } | Fail> {
  if (!isUuid(id)) return fail("not_found", "Записът не е намерен.", 404);
  try {
    return await withTx(sql, async (tx) => {
      if (entity === "events") {
        const [{ n }] = await tx<{ n: number }[]>`
          select count(*)::int as n from app.bookings b join app.class_sessions s on s.id = b.session_id
          where s.event_id = ${id} and b.status in ('confirmed', 'waitlisted') and s.starts_at > now()`;
        if (n > 0) return fail("in_use", `Събитието има ${n} активни записвания. Първо отменете датата му от графика.`, 409);
      }
      const [row] = await tx<Record<string, unknown>[]>`delete from ${tx(entity)} where id = ${id} returning *`;
      if (!row) return fail("not_found", "Записът не е намерен.", 404);
      await writeAudit(tx, ctx, { action: `${TARGET[entity]}.delete`, targetType: TARGET[entity], targetId: id, data: forAudit(row) });
      return { ok: true as const, row };
    });
  } catch (e) {
    return mapError(e, entity);
  }
}

/** Points a row at a newly uploaded image, returning the old path for clean-up. */
export async function setImage(
  sql: Sql,
  ctx: Ctx,
  entity: "instructors" | "class_types" | "events",
  id: string,
  path: string | null,
): Promise<{ ok: true; old: string | null } | Fail> {
  const col = entity === "instructors" ? "photo_path" : "image_path";
  return withTx(sql, async (tx) => {
    const [row] = await tx<{ old: string | null }[]>`select ${tx(col)} as old from ${tx(entity)} where id = ${id} for update`;
    if (!row) return fail("not_found", "Записът не е намерен.", 404);
    await tx`update ${tx(entity)} set ${tx(col)} = ${path} where id = ${id}`;
    await writeAudit(tx, ctx, { action: `${TARGET[entity]}.image`, targetType: TARGET[entity], targetId: id, data: { [col]: { from: row.old, to: path } } });
    return { ok: true as const, old: row.old };
  });
}

export async function getEntity(sql: Sql, entity: Entity, id: string): Promise<Record<string, unknown> | null> {
  if (!isUuid(id)) return null;
  const [row] = await sql<Record<string, unknown>[]>`select * from ${sql(entity)} where id = ${id}`;
  return row ?? null;
}
