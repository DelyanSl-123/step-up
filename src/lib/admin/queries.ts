import type { Sql } from "postgres";
import { writeAudit, writeAuditSafe, type AuditRow, type Ctx } from "@/lib/audit";
import type { Fail } from "@/lib/auth/service";
import { expireMemberships } from "@/lib/booking/memberships";
import { isUuid } from "@/lib/booking/service";
import { withTx } from "@/lib/db";
import { addDays, isIsoDay, sofiaDay } from "@/lib/format";

/* ------------------------------------------------------------------ */
/* Dashboard                                                          */
/* ------------------------------------------------------------------ */

export interface Dashboard {
  todaySessions: { id: string; title: string; starts_at: Date; ends_at: Date; room_name: string; instructor_name: string | null; capacity: number; confirmed: number; waitlisted: number; status: string }[];
  bookingsWeek: number;
  bookingsPrevWeek: number;
  fillRateWeek: number | null;
  requestedCards: number;
  activeCards: number;
  newCustomersMonth: number;
  openMessages: number;
  nextEvents: { id: string; title: string; starts_at: Date; capacity: number; confirmed: number }[];
}

export async function dashboard(sql: Sql, now = new Date()): Promise<Dashboard> {
  await expireMemberships(sql, now);
  const today = sofiaDay(now);
  const tomorrow = addDays(today, 1);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const twoWeeksAgo = new Date(now.getTime() - 14 * 86_400_000);
  const [todaySessions, [counts], nextEvents] = await Promise.all([
    sql<Dashboard["todaySessions"]>`
      select s.id, coalesce(ct.name, ev.title) as title, s.starts_at, s.ends_at, r.name as room_name, i.name as instructor_name,
        s.capacity, s.status,
        (select count(*)::int from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) as confirmed,
        (select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'waitlisted') as waitlisted
      from app.class_sessions s
      left join app.class_types ct on ct.id = s.class_type_id
      left join app.events ev on ev.id = s.event_id
      join app.rooms r on r.id = s.room_id
      left join app.instructors i on i.id = s.instructor_id
      where s.starts_at >= (${today}::date)::timestamp at time zone 'Europe/Sofia'
        and s.starts_at < (${tomorrow}::date)::timestamp at time zone 'Europe/Sofia'
      order by s.starts_at`,
    sql<{ bw: number; bpw: number; seats: number; taken: number; req: number; act: number; cust: number; msgs: number }[]>`
      select
        (select count(*)::int from app.bookings where created_at >= ${weekAgo} and status <> 'waitlisted') as bw,
        (select count(*)::int from app.bookings where created_at >= ${twoWeeksAgo} and created_at < ${weekAgo} and status <> 'waitlisted') as bpw,
        (select coalesce(sum(capacity), 0)::int from app.class_sessions where status = 'scheduled' and starts_at >= ${weekAgo} and starts_at < ${now}) as seats,
        (select count(*)::int from app.bookings b join app.class_sessions s on s.id = b.session_id
          where s.status = 'scheduled' and s.starts_at >= ${weekAgo} and s.starts_at < ${now} and b.status in ('confirmed', 'attended', 'no_show')) as taken,
        (select count(*)::int from app.memberships where status = 'requested') as req,
        (select count(*)::int from app.memberships where status = 'active') as act,
        (select count(*)::int from app.users where role = 'customer' and deleted_at is null and created_at >= ${new Date(now.getTime() - 30 * 86_400_000)}) as cust,
        (select count(*)::int from app.contact_messages where handled_at is null) as msgs`,
    sql<Dashboard["nextEvents"]>`
      select ev.id, ev.title, s.starts_at, s.capacity,
        (select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'confirmed') as confirmed
      from app.events ev join app.class_sessions s on s.event_id = ev.id
      where s.status = 'scheduled' and s.starts_at > ${now} order by s.starts_at limit 4`,
  ]);
  return {
    todaySessions,
    bookingsWeek: counts.bw,
    bookingsPrevWeek: counts.bpw,
    fillRateWeek: counts.seats > 0 ? counts.taken / counts.seats : null,
    requestedCards: counts.req,
    activeCards: counts.act,
    newCustomersMonth: counts.cust,
    openMessages: counts.msgs,
    nextEvents,
  };
}

/* ------------------------------------------------------------------ */
/* Schedule (admin view, includes cancelled sessions)                 */
/* ------------------------------------------------------------------ */

export interface AdminSession {
  id: string; title: string; class_type_id: string | null; event_id: string | null; starts_at: Date; ends_at: Date;
  room_id: string; room_name: string; instructor_id: string | null; instructor_name: string | null;
  capacity: number; confirmed: number; waitlisted: number; status: string; note: string | null; color: string;
}

export async function adminSessions(sql: Sql, fromDay: string, days: number): Promise<AdminSession[]> {
  const to = addDays(fromDay, days);
  return sql<AdminSession[]>`
    select s.id, coalesce(ct.name, ev.title) as title, s.class_type_id, s.event_id, s.starts_at, s.ends_at,
      s.room_id, r.name as room_name, s.instructor_id, i.name as instructor_name, s.capacity, s.status, s.note,
      coalesce(ct.color, 'purple') as color,
      (select count(*)::int from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) as confirmed,
      (select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'waitlisted') as waitlisted
    from app.class_sessions s
    left join app.class_types ct on ct.id = s.class_type_id
    left join app.events ev on ev.id = s.event_id
    join app.rooms r on r.id = s.room_id
    left join app.instructors i on i.id = s.instructor_id
    where s.starts_at >= (${fromDay}::date)::timestamp at time zone 'Europe/Sofia'
      and s.starts_at < (${to}::date)::timestamp at time zone 'Europe/Sofia'
    order by s.starts_at, r.sort`;
}

export async function adminSession(sql: Sql, id: string): Promise<AdminSession | null> {
  if (!isUuid(id)) return null;
  const [s] = await sql<AdminSession[]>`
    select s.id, coalesce(ct.name, ev.title) as title, s.class_type_id, s.event_id, s.starts_at, s.ends_at,
      s.room_id, r.name as room_name, s.instructor_id, i.name as instructor_name, s.capacity, s.status, s.note,
      coalesce(ct.color, 'purple') as color,
      (select count(*)::int from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) as confirmed,
      (select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'waitlisted') as waitlisted
    from app.class_sessions s
    left join app.class_types ct on ct.id = s.class_type_id
    left join app.events ev on ev.id = s.event_id
    join app.rooms r on r.id = s.room_id
    left join app.instructors i on i.id = s.instructor_id
    where s.id = ${id}`;
  return s ?? null;
}

export interface Attendee {
  booking_id: string; user_id: string; full_name: string; email: string; phone: string | null;
  status: string; created_at: Date; membership_name: string | null; position: number | null;
}

export async function sessionAttendees(sql: Sql, sessionId: string): Promise<Attendee[]> {
  return sql<Attendee[]>`
    select b.id as booking_id, u.id as user_id, u.full_name, u.email, u.phone, b.status, b.created_at, p.name as membership_name,
      case when b.status = 'waitlisted'
        then (row_number() over (partition by b.status order by b.created_at))::int end as position
    from app.bookings b join app.users u on u.id = b.user_id
    left join app.memberships m on m.id = b.membership_id
    left join app.plans p on p.id = m.plan_id
    where b.session_id = ${sessionId}
    order by case b.status when 'confirmed' then 0 when 'attended' then 0 when 'no_show' then 0 when 'waitlisted' then 1 else 2 end, b.created_at`;
}

/* ------------------------------------------------------------------ */
/* Bookings                                                           */
/* ------------------------------------------------------------------ */

export interface BookingRow {
  id: string; status: string; created_at: Date; starts_at: Date; title: string; session_id: string;
  user_id: string; full_name: string; email: string; membership_name: string | null;
}

export const BOOKING_STATUSES = ["confirmed", "waitlisted", "cancelled", "attended", "no_show"] as const;

export async function listBookings(
  sql: Sql,
  f: { from?: string; to?: string; status?: string; q?: string; page?: number },
): Promise<{ rows: BookingRow[]; total: number; pageSize: number }> {
  const pageSize = 50;
  const page = Math.max(1, Math.min(1000, f.page ?? 1));
  const from = isIsoDay(f.from) ? f.from : null;
  const to = isIsoDay(f.to) ? f.to : null;
  const status = (BOOKING_STATUSES as readonly string[]).includes(f.status ?? "") ? f.status! : null;
  const q = f.q?.trim().slice(0, 100) || null;
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`).toLowerCase()}%` : null;
  const where = sql`
    where (${from}::date is null or s.starts_at >= (${from}::date)::timestamp at time zone 'Europe/Sofia')
      and (${to}::date is null or s.starts_at < ((${to}::date) + 1)::timestamp at time zone 'Europe/Sofia')
      and (${status}::text is null or b.status = ${status})
      and (${like}::text is null or lower(u.full_name) like ${like} or u.email like ${like})`;
  const [rows, [{ total }]] = await Promise.all([
    sql<BookingRow[]>`
      select b.id, b.status, b.created_at, s.starts_at, coalesce(ct.name, ev.title) as title, s.id as session_id,
        u.id as user_id, u.full_name, u.email, p.name as membership_name
      from app.bookings b
      join app.class_sessions s on s.id = b.session_id
      left join app.class_types ct on ct.id = s.class_type_id
      left join app.events ev on ev.id = s.event_id
      join app.users u on u.id = b.user_id
      left join app.memberships m on m.id = b.membership_id
      left join app.plans p on p.id = m.plan_id
      ${where}
      order by s.starts_at desc, b.created_at
      limit ${pageSize} offset ${(page - 1) * pageSize}`,
    sql<{ total: number }[]>`
      select count(*)::int as total from app.bookings b
      join app.class_sessions s on s.id = b.session_id join app.users u on u.id = b.user_id ${where}`,
  ]);
  return { rows, total, pageSize };
}

/* ------------------------------------------------------------------ */
/* Customers                                                          */
/* ------------------------------------------------------------------ */

export interface CustomerRow {
  id: string; full_name: string; email: string; phone: string | null; role: string; created_at: Date;
  totp: boolean; bookings: number; active_cards: number; last_seen: Date | null;
}

export async function listCustomers(sql: Sql, q: string | undefined, page = 1): Promise<{ rows: CustomerRow[]; total: number; pageSize: number }> {
  const pageSize = 50;
  const term = q?.trim().slice(0, 100) || null;
  const like = term ? `%${term.replace(/[\\%_]/g, (c) => `\\${c}`).toLowerCase()}%` : null;
  const where = sql`where u.deleted_at is null and (${like}::text is null or lower(u.full_name) like ${like} or u.email like ${like} or coalesce(u.phone, '') like ${like})`;
  const [rows, [{ total }]] = await Promise.all([
    sql<CustomerRow[]>`
      select u.id, u.full_name, u.email, u.phone, u.role, u.created_at, u.totp_enabled_at is not null as totp,
        (select count(*)::int from app.bookings b where b.user_id = u.id and b.status <> 'cancelled') as bookings,
        (select count(*)::int from app.memberships m where m.user_id = u.id and m.status = 'active') as active_cards,
        (select max(last_seen_at) from app.sessions s where s.user_id = u.id) as last_seen
      from app.users u ${where}
      order by u.created_at desc limit ${pageSize} offset ${(Math.max(1, page) - 1) * pageSize}`,
    sql<{ total: number }[]>`select count(*)::int as total from app.users u ${where}`,
  ]);
  return { rows, total, pageSize };
}

export async function customerDetail(sql: Sql, ctx: Ctx, id: string) {
  if (!isUuid(id)) return null;
  const [user] = await sql<{ id: string; full_name: string; email: string; phone: string | null; role: string; created_at: Date; totp_enabled_at: Date | null; deleted_at: Date | null }[]>`
    select id, full_name, email, phone, role, created_at, totp_enabled_at, deleted_at from app.users where id = ${id}`;
  if (!user) return null;
  // Admins looking at someone's personal data is itself recorded.
  await writeAuditSafe(sql, ctx, { action: "admin.customer.viewed", targetType: "user", targetId: id });
  const [sessions, bookings] = await Promise.all([
    sql<{ ref: string; created_at: Date; last_seen_at: Date; user_agent: string | null }[]>`
      select left(id_hash, 12) as ref, created_at, last_seen_at, user_agent from app.sessions where user_id = ${id} order by last_seen_at desc`,
    sql<BookingRow[]>`
      select b.id, b.status, b.created_at, s.starts_at, coalesce(ct.name, ev.title) as title, s.id as session_id,
        u.id as user_id, u.full_name, u.email, p.name as membership_name
      from app.bookings b join app.class_sessions s on s.id = b.session_id
      left join app.class_types ct on ct.id = s.class_type_id left join app.events ev on ev.id = s.event_id
      join app.users u on u.id = b.user_id
      left join app.memberships m on m.id = b.membership_id left join app.plans p on p.id = m.plan_id
      where b.user_id = ${id} order by s.starts_at desc limit 100`,
  ]);
  return { user, sessions, bookings };
}

/** Admin signs a customer out everywhere (lost phone, shared computer...). */
export async function adminEndSessions(sql: Sql, ctx: Ctx, userId: unknown): Promise<{ ok: true; count: number } | Fail> {
  if (!isUuid(userId)) return { ok: false, error: "not_found", message: "Клиентът не е намерен.", status: 404 };
  const r = await sql`delete from app.sessions where user_id = ${userId}`;
  await writeAudit(sql, ctx, { action: "admin.sessions.ended", targetType: "user", targetId: userId, data: { count: r.count } });
  return { ok: true, count: r.count };
}

/* ------------------------------------------------------------------ */
/* Contact messages                                                   */
/* ------------------------------------------------------------------ */

export interface MessageRow { id: string; name: string; email: string; phone: string | null; topic: string; message: string; created_at: Date; handled_at: Date | null }

export async function listMessages(sql: Sql, open: boolean): Promise<MessageRow[]> {
  return sql<MessageRow[]>`
    select id, name, email, phone, topic, message, created_at, handled_at from app.contact_messages
    where (${open} and handled_at is null) or (not ${open} and handled_at is not null)
    order by created_at desc limit 200`;
}

export async function setMessageHandled(sql: Sql, ctx: Ctx, id: unknown, handled: boolean): Promise<{ ok: true } | Fail> {
  if (!isUuid(id)) return { ok: false, error: "not_found", message: "Съобщението не е намерено.", status: 404 };
  return withTx(sql, async (tx) => {
    const r = await tx`update app.contact_messages set handled_at = ${handled ? new Date() : null} where id = ${id}`;
    if (r.count === 0) return { ok: false as const, error: "not_found", message: "Съобщението не е намерено.", status: 404 };
    await writeAudit(tx, ctx, { action: handled ? "contact.handled" : "contact.reopened", targetType: "contact_message", targetId: id });
    return { ok: true as const };
  });
}

/* ------------------------------------------------------------------ */
/* Reports                                                            */
/* ------------------------------------------------------------------ */

export interface Reports {
  weekly: { week: string; bookings: number; attended: number; cancelled: number }[];
  byClass: { title: string; sessions: number; seats: number; taken: number }[];
  byInstructor: { name: string; sessions: number; taken: number }[];
  byHour: { hour: number; taken: number; seats: number }[];
  cardsSold: { month: string; count: number; revenue_cents: number }[];
  totals: { bookings: number; customers: number; revenue_cents: number; noShowRate: number | null };
}

/** Last `weeks` weeks up to now. "taken" counts confirmed, attended and no-show bookings. */
export async function reports(sql: Sql, weeks = 12, now = new Date()): Promise<Reports> {
  const from = new Date(now.getTime() - weeks * 7 * 86_400_000);
  const [weekly, byClass, byInstructor, byHour, cardsSold, [totals]] = await Promise.all([
    sql<Reports["weekly"]>`
      select to_char(date_trunc('week', s.starts_at at time zone 'Europe/Sofia'), 'YYYY-MM-DD') as week,
        count(*) filter (where b.status in ('confirmed', 'attended', 'no_show'))::int as bookings,
        count(*) filter (where b.status = 'attended')::int as attended,
        count(*) filter (where b.status = 'cancelled')::int as cancelled
      from app.bookings b join app.class_sessions s on s.id = b.session_id
      where s.starts_at >= ${from} and s.starts_at < ${now}
      group by 1 order by 1`,
    sql<Reports["byClass"]>`
      select coalesce(ct.name, ev.title) as title, count(*)::int as sessions, sum(s.capacity)::int as seats,
        coalesce(sum(t.taken), 0)::int as taken
      from app.class_sessions s
      left join app.class_types ct on ct.id = s.class_type_id
      left join app.events ev on ev.id = s.event_id
      left join lateral (select count(*)::int as taken from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) t on true
      where s.status = 'scheduled' and s.starts_at >= ${from} and s.starts_at < ${now}
      group by 1 order by taken desc limit 12`,
    sql<Reports["byInstructor"]>`
      select i.name, count(*)::int as sessions, coalesce(sum(t.taken), 0)::int as taken
      from app.class_sessions s join app.instructors i on i.id = s.instructor_id
      left join lateral (select count(*)::int as taken from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) t on true
      where s.status = 'scheduled' and s.starts_at >= ${from} and s.starts_at < ${now}
      group by i.name order by taken desc`,
    sql<Reports["byHour"]>`
      select extract(hour from s.starts_at at time zone 'Europe/Sofia')::int as hour,
        coalesce(sum(t.taken), 0)::int as taken, sum(s.capacity)::int as seats
      from app.class_sessions s
      left join lateral (select count(*)::int as taken from app.bookings b where b.session_id = s.id and b.status in ('confirmed', 'attended', 'no_show')) t on true
      where s.status = 'scheduled' and s.starts_at >= ${from} and s.starts_at < ${now}
      group by 1 order by 1`,
    sql<Reports["cardsSold"]>`
      select to_char(date_trunc('month', activated_at at time zone 'Europe/Sofia'), 'YYYY-MM') as month,
        count(*)::int as count, sum(price_cents)::int as revenue_cents
      from app.memberships where activated_at >= ${new Date(now.getTime() - 365 * 86_400_000)}
      group by 1 order by 1`,
    sql<{ bookings: number; customers: number; revenue_cents: number; attended: number; no_show: number }[]>`
      select
        (select count(*)::int from app.bookings b join app.class_sessions s on s.id = b.session_id
          where s.starts_at >= ${from} and s.starts_at < ${now} and b.status in ('confirmed', 'attended', 'no_show')) as bookings,
        (select count(distinct b.user_id)::int from app.bookings b join app.class_sessions s on s.id = b.session_id
          where s.starts_at >= ${from} and s.starts_at < ${now} and b.status in ('confirmed', 'attended', 'no_show')) as customers,
        (select coalesce(sum(price_cents), 0)::int from app.memberships where activated_at >= ${from}) as revenue_cents,
        (select count(*)::int from app.bookings where status = 'attended' and created_at >= ${from}) as attended,
        (select count(*)::int from app.bookings where status = 'no_show' and created_at >= ${from}) as no_show`,
  ]);
  const marked = totals.attended + totals.no_show;
  return {
    weekly, byClass, byInstructor, byHour, cardsSold,
    totals: { bookings: totals.bookings, customers: totals.customers, revenue_cents: totals.revenue_cents, noShowRate: marked ? totals.no_show / marked : null },
  };
}

/* ------------------------------------------------------------------ */
/* Audit log                                                          */
/* ------------------------------------------------------------------ */

export interface AuditFilter { from?: string; to?: string; actor?: string; action?: string; result?: string; target?: string; page?: number }

export interface AuditListRow extends AuditRow { actor_name: string | null }

function auditWhere(sql: Sql, f: AuditFilter) {
  const from = isIsoDay(f.from) ? f.from : null;
  const to = isIsoDay(f.to) ? f.to : null;
  const result = ["success", "failure", "blocked"].includes(f.result ?? "") ? f.result! : null;
  const action = f.action?.trim().slice(0, 80) || null;
  const actor = f.actor?.trim().slice(0, 100).toLowerCase() || null;
  const target = f.target?.trim().slice(0, 80) || null;
  const esc = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
  return sql`
    where (${from}::date is null or a.at >= (${from}::date)::timestamp at time zone 'Europe/Sofia')
      and (${to}::date is null or a.at < ((${to}::date) + 1)::timestamp at time zone 'Europe/Sofia')
      and (${result}::text is null or a.result = ${result})
      and (${action}::text is null or a.action like ${action ? `${esc(action)}%` : null})
      and (${target}::text is null or a.target_id = ${target} or a.target_type = ${target})
      and (${actor}::text is null or a.actor_id::text = ${actor} or lower(u.email) like ${actor ? `%${esc(actor)}%` : null} or lower(u.full_name) like ${actor ? `%${esc(actor)}%` : null})`;
}

export async function listAudit(sql: Sql, f: AuditFilter, pageSize = 50): Promise<{ rows: AuditListRow[]; total: number; pageSize: number }> {
  const page = Math.max(1, Math.min(10_000, f.page ?? 1));
  const where = auditWhere(sql, f);
  const [rows, [{ total }]] = await Promise.all([
    sql<AuditListRow[]>`
      select a.*, u.full_name as actor_name from app.audit_log a left join app.users u on u.id = a.actor_id
      ${where} order by a.id desc limit ${pageSize} offset ${(page - 1) * pageSize}`,
    sql<{ total: number }[]>`select count(*)::int as total from app.audit_log a left join app.users u on u.id = a.actor_id ${where}`,
  ]);
  return { rows, total, pageSize };
}

export async function auditRow(sql: Sql, id: number): Promise<AuditListRow | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const [r] = await sql<AuditListRow[]>`select a.*, u.full_name as actor_name from app.audit_log a left join app.users u on u.id = a.actor_id where a.id = ${id}`;
  return r ?? null;
}

function csvCell(v: unknown): string {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  // Stop spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV of the filtered log (max 10 000 rows). The export itself is logged. */
export async function exportAuditCsv(sql: Sql, ctx: Ctx, f: AuditFilter): Promise<string> {
  const where = auditWhere(sql, f);
  const rows = await sql<AuditListRow[]>`
    select a.*, u.full_name as actor_name from app.audit_log a left join app.users u on u.id = a.actor_id
    ${where} order by a.id desc limit 10000`;
  await writeAudit(sql, ctx, { action: "admin.audit.exported", data: { rows: rows.length, filter: JSON.stringify(f) } });
  const head = ["id", "at", "actor_type", "actor_id", "actor_name", "action", "result", "reason", "target_type", "target_id", "ip", "request_id", "data", "hash"];
  const lines = rows.map((r) => [r.id, r.at, r.actor_type, r.actor_id, r.actor_name, r.action, r.result, r.reason, r.target_type, r.target_id, r.ip, r.request_id, r.data, r.hash].map(csvCell).join(","));
  return "﻿" + [head.join(","), ...lines].join("\r\n");
}

export { csvCell as _csvCell };
