import { z } from "zod";

/**
 * Checks for the studio's catalogue forms (rooms, instructors, class types, events,
 * plans, gallery items), run in the browser for quick, clear messages. The database
 * checks the same limits again (constraints + admin_save), so these are a convenience.
 */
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

const TITLE_FIELD: Partial<Record<Entity, "name" | "title">> = { class_types: "name", events: "title" };

export type Fail = { ok: false; message: string; field?: string };

/** Form fields → the JSON for admin_save. New rows get a slug from the title when none is given. */
export function parseEntity(entity: Entity, raw: Record<string, unknown>, isNew: boolean): { ok: true; data: Record<string, unknown> } | Fail {
  const r = SCHEMAS[entity].safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    return { ok: false, message: issue.message, field: String(issue.path[0] ?? "") };
  }
  const data: Record<string, unknown> = { ...(r.data as Record<string, unknown>) };
  const titleField = TITLE_FIELD[entity];
  if (titleField && !data.slug) {
    if (isNew) data.slug = slugify(String(data[titleField]));
    else delete data.slug;
  }
  return { ok: true, data };
}

export const ENTITIES = Object.keys(SCHEMAS) as Entity[];
