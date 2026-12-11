import { cache } from "react";
export const TZ = "Europe/Sofia";

const dateFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const shortDateFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const dayShortFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, weekday: "short" });
const dayNumFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, day: "numeric" });
const isoDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const dateTimeFmt = new Intl.DateTimeFormat("bg-BG", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export const fmtDate = (d: Date | string) => dateFmt.format(new Date(d));
export const fmtShortDate = (d: Date | string) => shortDateFmt.format(new Date(d)).replace(/\s?г\.?$/, "");
export const fmtTime = (d: Date | string) => timeFmt.format(new Date(d));
export const fmtDayShort = (d: Date | string) => dayShortFmt.format(new Date(d)).replace(".", "");
export const fmtDayNum = (d: Date | string) => dayNumFmt.format(new Date(d));
export const fmtDateTime = (d: Date | string) => dateTimeFmt.format(new Date(d)).replace(/\s?г\.?,?/, ",");
/** YYYY-MM-DD of the instant in Sofia time. */
export const sofiaDay = (d: Date | string) => isoDayFmt.format(new Date(d));

export function fmtEur(cents: number | null | undefined): string {
  if (cents == null) return "Безплатно";
  const v = cents / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(2).replace(".", ",")} €`;
}

/** Monday (YYYY-MM-DD) of the Sofia week that contains the given day. */
export function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

export const CATEGORY_LABEL: Record<string, string> = {
  dance: "Танци",
  fitness: "Фитнес",
  kids: "Деца",
  wellness: "Йога и стречинг",
};

export const LEVEL_LABEL: Record<string, string> = {
  all: "Всички нива",
  beginner: "Начинаещи",
  intermediate: "Средно ниво",
  advanced: "Напреднали",
};

/** One "now" per server request, so a page renders consistently. */
export const requestNow = cache((): number => Date.now());
