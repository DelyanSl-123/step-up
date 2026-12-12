import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { createSql } from "../../src/lib/db";
import type { Ctx } from "../../src/lib/audit";
import type { AuthDeps } from "../../src/lib/auth/service";
import { SESSION, hashPassword } from "../../src/lib/security/core";

export const TOTP_KEY = randomBytes(32).toString("base64");
export const GOOD_PASSWORD = "танцувам всяка сряда 7";

let sql: postgres.Sql | undefined;
export function testSql(): postgres.Sql {
  if (!sql) sql = createSql(process.env.TEST_DATABASE_URL!, 20);
  return sql;
}
export async function closeSql() {
  await sql?.end();
  sql = undefined;
}

export async function resetData(s = testSql()) {
  await s.unsafe(`
    alter table app.audit_log disable trigger audit_log_guard;
    truncate app.bookings, app.memberships, app.plans, app.class_sessions, app.events, app.class_types,
      app.instructors, app.rooms, app.gallery_items, app.contact_messages, app.email_outbox,
      app.rate_limit_hits, app.audit_log, app.sessions, app.pending_logins, app.recovery_codes,
      app.password_resets, app.users restart identity cascade;
    alter table app.audit_log enable trigger audit_log_guard;`);
}

export function ctx(over: Partial<Ctx> = {}): Ctx {
  return { requestId: `req-${randomBytes(4).toString("hex")}`, ip: "203.0.113.7", userAgent: "vitest", actorType: "guest", actorId: null, sessionRef: null, ...over };
}

/** A controllable clock plus fakes for the network-bound checks. */
export function deps(over: Partial<AuthDeps> & { at?: Date } = {}): AuthDeps & { clock: { t: number } } {
  const clock = { t: (over.at ?? new Date("2027-03-01T10:00:00Z")).getTime() };
  return {
    now: () => new Date(clock.t),
    verifyCaptcha: async (token) => token === "pass",
    isBreached: async () => false,
    totpKey: () => TOTP_KEY,
    session: { ...SESSION },
    ...over,
    clock,
  };
}

let n = 0;
export async function makeUser(s: postgres.Sql, opts: { role?: "customer" | "admin"; email?: string; password?: string } = {}) {
  n++;
  const email = opts.email ?? `user${n}-${randomBytes(3).toString("hex")}@example.com`;
  const hash = await hashPassword(opts.password ?? GOOD_PASSWORD);
  const [u] = await s<{ id: string; email: string }[]>`
    insert into app.users (email, password_hash, full_name, role) values (${email}, ${hash}, ${"Тест Потребител " + n}, ${opts.role ?? "customer"})
    returning id, email`;
  return u;
}

export async function makeRoom(s: postgres.Sql, capacity = 20) {
  const [r] = await s<{ id: string }[]>`insert into app.rooms (name, capacity) values (${"Зала " + ++n}, ${capacity}) returning id`;
  return r.id;
}

export async function makeInstructor(s: postgres.Sql) {
  const [r] = await s<{ id: string }[]>`insert into app.instructors (name) values (${"Инструктор " + ++n}) returning id`;
  return r.id;
}

export async function makeClassType(s: postgres.Sql) {
  const [r] = await s<{ id: string }[]>`
    insert into app.class_types (name, slug, category) values (${"Клас " + ++n}, ${"klas-" + n + "-" + randomBytes(2).toString("hex")}, 'dance') returning id`;
  return r.id;
}

export async function makeSession(s: postgres.Sql, opts: { startsAt: Date; minutes?: number; capacity?: number; roomId?: string; instructorId?: string | null; classTypeId?: string }) {
  const roomId = opts.roomId ?? (await makeRoom(s, 100));
  const classTypeId = opts.classTypeId ?? (await makeClassType(s));
  const ends = new Date(opts.startsAt.getTime() + (opts.minutes ?? 60) * 60_000);
  const [r] = await s<{ id: string }[]>`
    insert into app.class_sessions (class_type_id, room_id, instructor_id, starts_at, ends_at, capacity)
    values (${classTypeId}, ${roomId}, ${opts.instructorId ?? null}, ${opts.startsAt}, ${ends}, ${opts.capacity ?? 10}) returning id`;
  return r.id;
}

export async function makePlan(s: postgres.Sql, opts: { kind?: "single" | "pack" | "unlimited"; visits?: number | null; days?: number } = {}) {
  const kind = opts.kind ?? "pack";
  const visits = kind === "unlimited" ? null : opts.visits ?? 8;
  const [p] = await s<{ id: string }[]>`
    insert into app.plans (name, kind, visits, validity_days, price_cents) values (${"Карта " + ++n}, ${kind}, ${visits}, ${opts.days ?? 30}, 6000) returning id`;
  return p.id;
}

export const hoursFrom = (base: Date, h: number) => new Date(base.getTime() + h * 3_600_000);
