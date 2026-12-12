/**
 * Booking engine: real-time availability, no overbooking, no overlapping bookings for
 * the same customer, waiting lists with automatic promotion, and visit cards.
 *
 * The database is the final guard (capacity trigger + exclusion constraints), so even
 * two requests in the same millisecond can't overbook; this module turns those
 * guarantees into clear messages and keeps the waiting list moving.
 */
import { writeAudit, type Ctx } from "@/lib/audit";
import { pgConstraint, pgMessage, withTx, type Sql } from "@/lib/db";
import { enqueueEmail } from "@/lib/email/outbox";
import { fmtDate, fmtTime, isIsoDay, sofiaDay } from "@/lib/format";
import { consume, LIMITS, retryMessage } from "@/lib/rate-limit";
import type postgres from "postgres";
import type { Fail } from "@/lib/auth/service";

/** Cancel at least this long before the start to get the visit back. */
export const FREE_CANCEL_HOURS = 12;

export interface SessionView {
  id: string;
  starts_at: Date;
  ends_at: Date;
  capacity: number;
  status: "scheduled" | "cancelled";
  note: string | null;
  class_type_id: string | null;
  event_id: string | null;
  title: string;
  slug: string | null;
  category: string | null;
  level: string | null;
  color: string;
  room_id: string;
  room_name: string;
  instructor_id: string | null;
  instructor_name: string | null;
  confirmed: number;
  waitlisted: number;
  my_status: "confirmed" | "waitlisted" | null;
  my_booking_id: string | null;
}

export interface SessionFilter {
  from: Date;
  to: Date;
  category?: string | null;
  instructorId?: string | null;
  includeCancelled?: boolean;
  kind?: "class" | "event" | "all";
  userId?: string | null;
}

export async function listSessions(sql: Sql, f: SessionFilter): Promise<SessionView[]> {
  const userId = f.userId ?? null;
  return sql<SessionView[]>`
    select s.id, s.starts_at, s.ends_at, s.capacity, s.status, s.note, s.class_type_id, s.event_id,
      coalesce(ct.name, ev.title) as title,
      coalesce(ct.slug, ev.slug) as slug,
      case when ev.id is not null then 'events' else ct.category end as category,
      ct.level,
      coalesce(ct.color, 'purple') as color,
      r.id as room_id, r.name as room_name,
      i.id as instructor_id, i.name as instructor_name,
      (select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'confirmed') as confirmed,
      (select count(*)::int from app.bookings b where b.session_id = s.id and b.status = 'waitlisted') as waitlisted,
      mb.status as my_status, mb.id as my_booking_id
    from app.class_sessions s
    left join app.class_types ct on ct.id = s.class_type_id
    left join app.events ev on ev.id = s.event_id
    join app.rooms r on r.id = s.room_id
    left join app.instructors i on i.id = s.instructor_id
    left join lateral (
      select b.id, b.status from app.bookings b
      where b.session_id = s.id and b.user_id = ${userId} and b.status in ('confirmed', 'waitlisted')
      limit 1
    ) mb on true
    where s.starts_at >= ${f.from} and s.starts_at < ${f.to}
      and (${f.includeCancelled ?? false} or s.status = 'scheduled')
      and (${f.kind ?? "all"} = 'all'
        or (${f.kind ?? "all"} = 'class' and s.class_type_id is not null)
        or (${f.kind ?? "all"} = 'event' and s.event_id is not null))
      and (${f.category ?? null}::text is null
        or ct.category = ${f.category ?? null}
        or (${f.category ?? null} = 'events' and s.event_id is not null))
      and (${f.instructorId ?? null}::uuid is null or s.instructor_id = ${f.instructorId ?? null})
      and (ev.id is null or ev.published)
    order by s.starts_at, title`;
}

export async function getSession(sql: Sql, id: string, userId: string | null = null): Promise<SessionView | null> {
  if (!isUuid(id)) return null;
  const rows = await listSessions(sql, { from: new Date(0), to: new Date("2999-01-01"), includeCancelled: true, userId });
  return rows.find((r) => r.id === id) ?? null;
}

export function isTime(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function fail(error: string, message: string, status = 400): Fail {
  return { ok: false, error, message, status };
}

interface LockedSession {
  id: string;
  starts_at: Date;
  ends_at: Date;
  capacity: number;
  status: string;
  title: string;
  room_name: string;
}

async function lockSession(tx: postgres.TransactionSql, sessionId: string): Promise<LockedSession | null> {
  const [s] = await tx<LockedSession[]>`
    select s.id, s.starts_at, s.ends_at, s.capacity, s.status, coalesce(ct.name, ev.title) as title, r.name as room_name
    from app.class_sessions s
    left join app.class_types ct on ct.id = s.class_type_id
    left join app.events ev on ev.id = s.event_id
    join app.rooms r on r.id = s.room_id
    where s.id = ${sessionId}
    for update of s`;
  return s ?? null;
}

function emailInfo(s: LockedSession) {
  return { className: s.title, date: fmtDate(s.starts_at), time: fmtTime(s.starts_at), room: s.room_name };
}

/** Earliest-expiring active card that covers the session's day and still has visits. */
async function pickMembership(tx: postgres.TransactionSql, userId: string, startsAt: Date): Promise<{ id: string; name: string } | null> {
  const day = sofiaDay(startsAt);
  const [m] = await tx<{ id: string; name: string }[]>`
    select m.id, p.name from app.memberships m join app.plans p on p.id = m.plan_id
    where m.user_id = ${userId} and m.status = 'active'
      and m.starts_on <= ${day}::date and m.ends_on >= ${day}::date
      and (m.visits_total is null or m.visits_used < m.visits_total)
    order by m.ends_on, m.created_at
    limit 1
    for update of m`;
  if (!m) return null;
  await tx`update app.memberships set visits_used = visits_used + 1 where id = ${m.id}`;
  return m;
}

export type BookResult = { ok: true; status: "confirmed" | "waitlisted"; bookingId: string; position?: number } | Fail;

export async function bookSession(
  sql: Sql,
  ctx: Ctx,
  userId: string,
  sessionId: unknown,
  now: Date = new Date(),
): Promise<BookResult> {
  if (!isUuid(sessionId)) return fail("not_found", "Часът не е намерен.", 404);
  const limit = await consume(sql, `booking:user:${userId}`, LIMITS.bookingPerUser.max, LIMITS.bookingPerUser.windowMs, now);
  if (limit.limited) return { ...fail("rate_limited", retryMessage(limit.retryAfterSec), 429), retryAfterSec: limit.retryAfterSec };

  try {
    return await withTx(sql, async (tx) => {
      const s = await lockSession(tx, sessionId);
      if (!s) return fail("not_found", "Часът не е намерен.", 404);
      if (s.status !== "scheduled") return fail("cancelled", "Този час е отменен.", 409);
      if (new Date(s.starts_at).getTime() <= now.getTime()) return fail("started", "Този час вече е започнал или е минал.", 409);

      const [existing] = await tx<{ status: string }[]>`
        select status from app.bookings where session_id = ${sessionId} and user_id = ${userId}
          and status in ('confirmed', 'waitlisted')`;
      if (existing) {
        return fail("already_booked", existing.status === "confirmed" ? "Вече сте записани за този час." : "Вече сте в списъка на чакащи за този час.", 409);
      }
      const [{ taken }] = await tx<{ taken: number }[]>`
        select count(*)::int as taken from app.bookings where session_id = ${sessionId} and status = 'confirmed'`;
      const [u] = await tx<{ email: string }[]>`select email from app.users where id = ${userId}`;

      if (taken < s.capacity) {
        const [clash] = await tx<{ title: string }[]>`
          select coalesce(ct.name, ev.title) as title from app.bookings b
          join app.class_sessions cs on cs.id = b.session_id
          left join app.class_types ct on ct.id = cs.class_type_id
          left join app.events ev on ev.id = cs.event_id
          where b.user_id = ${userId} and b.status = 'confirmed'
            and b.during && tstzrange(${s.starts_at}::timestamptz, ${s.ends_at}::timestamptz, '[)')
          limit 1`;
        if (clash) return fail("overlap", `По това време вече сте записани за „${clash.title}“.`, 409);
        const membership = await pickMembership(tx, userId, s.starts_at);
        const [b] = await tx<{ id: string }[]>`
          insert into app.bookings (session_id, user_id, status, membership_id, during, confirmed_at)
          values (${sessionId}, ${userId}, 'confirmed', ${membership?.id ?? null}, tstzrange(${s.starts_at}::timestamptz, ${s.ends_at}::timestamptz, '[)'), now())
          returning id`;
        await writeAudit(tx, ctx, {
          action: "booking.create",
          targetType: "booking",
          targetId: b.id,
          data: { session_id: sessionId, status: "confirmed", membership_id: membership?.id ?? null },
        });
        await enqueueEmail(tx, u.email, "booking_confirmed", { ...emailInfo(s), paidWith: membership?.name ?? null });
        return { ok: true as const, status: "confirmed" as const, bookingId: b.id };
      }

      const [b] = await tx<{ id: string }[]>`
        insert into app.bookings (session_id, user_id, status, during)
        values (${sessionId}, ${userId}, 'waitlisted', tstzrange(${s.starts_at}::timestamptz, ${s.ends_at}::timestamptz, '[)'))
        returning id`;
      const [{ position }] = await tx<{ position: number }[]>`
        select count(*)::int as position from app.bookings where session_id = ${sessionId} and status = 'waitlisted'`;
      await writeAudit(tx, ctx, {
        action: "booking.waitlist",
        targetType: "booking",
        targetId: b.id,
        data: { session_id: sessionId, status: "waitlisted", position },
      });
      await enqueueEmail(tx, u.email, "booking_waitlisted", { ...emailInfo(s), position });
      return { ok: true as const, status: "waitlisted" as const, bookingId: b.id, position };
    });
  } catch (e) {
    return mapBookingError(e);
  }
}

function mapBookingError(e: unknown): Fail {
  const c = pgConstraint(e);
  const m = pgMessage(e);
  if (c === "bookings_customer_overlap") return fail("overlap", "По това време вече сте записани за друг час.", 409);
  if (c === "bookings_one_live_per_user") return fail("already_booked", "Вече сте записани за този час.", 409);
  if (m.includes("session_full")) return fail("full", "Местата току-що свършиха. Опитайте отново, за да влезете в списъка на чакащи.", 409);
  if (m.includes("session_cancelled")) return fail("cancelled", "Този час е отменен.", 409);
  throw e;
}

/**
 * Fills free places from the waiting list, oldest first. A waiting customer who has
 * meanwhile booked another class at the same time is skipped (keeps their place).
 */
export async function promoteWaitlist(tx: postgres.TransactionSql, ctx: Ctx, sessionId: string, now: Date = new Date()): Promise<string[]> {
  const s = await lockSession(tx, sessionId);
  if (!s || s.status !== "scheduled" || new Date(s.starts_at).getTime() <= now.getTime()) return [];
  const promoted: string[] = [];
  const skipped: string[] = [];
  for (;;) {
    const [{ taken }] = await tx<{ taken: number }[]>`
      select count(*)::int as taken from app.bookings where session_id = ${sessionId} and status = 'confirmed'`;
    if (taken >= s.capacity) break;
    const [next] = await tx<{ id: string; user_id: string; email: string }[]>`
      select b.id, b.user_id, u.email from app.bookings b join app.users u on u.id = b.user_id
      where b.session_id = ${sessionId} and b.status = 'waitlisted'
        and not (b.id = any(${skipped}::uuid[]))
      order by b.created_at, b.id limit 1 for update of b`;
    if (!next) break;
    try {
      await tx.savepoint(async (sp) => {
        const membership = await pickMembership(sp, next.user_id, s.starts_at);
        await sp`update app.bookings set status = 'confirmed', confirmed_at = now(), membership_id = ${membership?.id ?? null} where id = ${next.id}`;
        await writeAudit(sp, ctx, {
          action: "booking.promoted",
          actorType: "system",
          actorId: null,
          targetType: "booking",
          targetId: next.id,
          data: { session_id: sessionId, status: { from: "waitlisted", to: "confirmed" } },
        });
        await enqueueEmail(sp, next.email, "booking_promoted", emailInfo(s));
      });
      promoted.push(next.id);
    } catch (e) {
      if (pgConstraint(e) === "bookings_customer_overlap") {
        skipped.push(next.id);
        continue;
      }
      throw e;
    }
  }
  return promoted;
}

export async function cancelBooking(
  sql: Sql,
  ctx: Ctx,
  actor: { userId: string; isAdmin: boolean },
  bookingId: unknown,
  now: Date = new Date(),
): Promise<{ ok: true; refunded: boolean; late: boolean } | Fail> {
  if (!isUuid(bookingId)) return fail("not_found", "Резервацията не е намерена.", 404);
  return withTx(sql, async (tx) => {
    const [b0] = await tx<{ session_id: string }[]>`select session_id from app.bookings where id = ${bookingId}`;
    if (!b0) return fail("not_found", "Резервацията не е намерена.", 404);
    // Lock order: session first, then booking (same as booking and promotion).
    const s = await lockSession(tx, b0.session_id);
    const [b] = await tx<{ id: string; user_id: string; status: string; membership_id: string | null; email: string }[]>`
      select b.id, b.user_id, b.status, b.membership_id, u.email
      from app.bookings b join app.users u on u.id = b.user_id where b.id = ${bookingId} for update of b`;
    if (!b || !s || (b.user_id !== actor.userId && !actor.isAdmin)) return fail("not_found", "Резервацията не е намерена.", 404);
    if (b.status !== "confirmed" && b.status !== "waitlisted") return fail("not_active", "Тази резервация вече не е активна.", 409);
    const startsIn = new Date(s.starts_at).getTime() - now.getTime();
    if (startsIn <= 0 && !actor.isAdmin) return fail("started", "Часът вече е започнал и не може да бъде отказан.", 409);

    const late = b.status === "confirmed" && startsIn < FREE_CANCEL_HOURS * 3_600_000;
    const refunded = !!b.membership_id && b.status === "confirmed" && (!late || actor.isAdmin);
    await tx`
      update app.bookings set status = 'cancelled', cancelled_at = now(),
        cancel_reason = ${actor.isAdmin && b.user_id !== actor.userId ? "admin" : late ? "late" : "customer"}
      where id = ${b.id}`;
    if (refunded) await tx`update app.memberships set visits_used = greatest(visits_used - 1, 0) where id = ${b.membership_id}`;
    await writeAudit(tx, ctx, {
      action: "booking.cancel",
      targetType: "booking",
      targetId: b.id,
      data: { session_id: s.id, status: { from: b.status, to: "cancelled" }, late, refunded },
    });
    await enqueueEmail(tx, b.email, "booking_cancelled", { ...emailInfo(s), refunded, late: late && !refunded });
    if (b.status === "confirmed") await promoteWaitlist(tx, ctx, s.id, now);
    return { ok: true as const, refunded, late };
  });
}

/** Admin: cancel a whole class. Everyone is told, visits are returned. */
export async function cancelClassSession(sql: Sql, ctx: Ctx, sessionId: unknown, note: string | null): Promise<{ ok: true; affected: number } | Fail> {
  if (!isUuid(sessionId)) return fail("not_found", "Часът не е намерен.", 404);
  return withTx(sql, async (tx) => {
    const s = await lockSession(tx, sessionId);
    if (!s) return fail("not_found", "Часът не е намерен.", 404);
    if (s.status === "cancelled") return fail("already", "Часът вече е отменен.", 409);
    await tx`update app.class_sessions set status = 'cancelled', note = ${note} where id = ${sessionId}`;
    const affected = await tx<{ id: string; membership_id: string | null; was: string; email: string }[]>`
      with old as (
        select b.id, b.status as was from app.bookings b
        where b.session_id = ${sessionId} and b.status in ('confirmed', 'waitlisted') for update)
      update app.bookings b set status = 'cancelled', cancelled_at = now(), cancel_reason = 'session_cancelled'
      from old, app.users u
      where b.id = old.id and u.id = b.user_id
      returning b.id, b.membership_id, old.was, u.email`;
    for (const a of affected) {
      if (a.membership_id && a.was === "confirmed") await tx`update app.memberships set visits_used = greatest(visits_used - 1, 0) where id = ${a.membership_id}`;
      await enqueueEmail(tx, a.email, "session_cancelled", { ...emailInfo(s), note });
    }
    await writeAudit(tx, ctx, {
      action: "session.cancel",
      targetType: "class_session",
      targetId: sessionId,
      data: { status: { from: "scheduled", to: "cancelled" }, bookings_cancelled: affected.length, note },
    });
    return { ok: true as const, affected: affected.length };
  });
}

export async function setAttendance(sql: Sql, ctx: Ctx, bookingId: unknown, status: "attended" | "no_show" | "confirmed"): Promise<{ ok: true } | Fail> {
  if (!isUuid(bookingId)) return fail("not_found", "Резервацията не е намерена.", 404);
  return withTx(sql, async (tx) => {
    const [b] = await tx<{ status: string }[]>`select status from app.bookings where id = ${bookingId} for update`;
    if (!b || !["confirmed", "attended", "no_show"].includes(b.status)) return fail("not_active", "Резервацията не е активна.", 409);
    await tx`update app.bookings set status = ${status} where id = ${bookingId}`;
    await writeAudit(tx, ctx, { action: "booking.attendance", targetType: "booking", targetId: bookingId, data: { status: { from: b.status, to: status } } });
    return { ok: true as const };
  });
}

export interface MyBooking {
  id: string;
  status: string;
  session_id: string;
  starts_at: Date;
  ends_at: Date;
  title: string;
  room_name: string;
  instructor_name: string | null;
  session_status: string;
  membership_name: string | null;
  position: number | null;
}

export async function myBookings(sql: Sql, userId: string): Promise<{ upcoming: MyBooking[]; history: MyBooking[] }> {
  const rows = await sql<MyBooking[]>`
    select b.id, b.status, s.id as session_id, s.starts_at, s.ends_at, coalesce(ct.name, ev.title) as title,
      r.name as room_name, i.name as instructor_name, s.status as session_status, p.name as membership_name,
      case when b.status = 'waitlisted' then (
        select count(*)::int from app.bookings w where w.session_id = b.session_id and w.status = 'waitlisted'
          and (w.created_at, w.id) <= (b.created_at, b.id)) end as position
    from app.bookings b
    join app.class_sessions s on s.id = b.session_id
    left join app.class_types ct on ct.id = s.class_type_id
    left join app.events ev on ev.id = s.event_id
    join app.rooms r on r.id = s.room_id
    left join app.instructors i on i.id = s.instructor_id
    left join app.memberships m on m.id = b.membership_id
    left join app.plans p on p.id = m.plan_id
    where b.user_id = ${userId}
    order by s.starts_at desc
    limit 300`;
  const now = Date.now();
  return {
    upcoming: rows.filter((r) => ["confirmed", "waitlisted"].includes(r.status) && new Date(r.ends_at).getTime() > now).reverse(),
    history: rows.filter((r) => !(["confirmed", "waitlisted"].includes(r.status) && new Date(r.ends_at).getTime() > now)),
  };
}

/** Cron: reminder emails for classes starting in the next 24 hours. */
export async function sendReminders(sql: Sql, now: Date = new Date()): Promise<number> {
  return withTx(sql, async (tx) => {
    const due = await tx<{ id: string; email: string; starts_at: Date; title: string; room_name: string }[]>`
      select b.id, u.email, s.starts_at, coalesce(ct.name, ev.title) as title, r.name as room_name
      from app.bookings b
      join app.users u on u.id = b.user_id
      join app.class_sessions s on s.id = b.session_id
      left join app.class_types ct on ct.id = s.class_type_id
      left join app.events ev on ev.id = s.event_id
      join app.rooms r on r.id = s.room_id
      where b.status = 'confirmed' and b.reminder_sent_at is null and s.status = 'scheduled'
        and s.starts_at > ${new Date(now.getTime() + 2 * 3_600_000)}
        and s.starts_at <= ${new Date(now.getTime() + 24 * 3_600_000)}
      for update of b skip locked`;
    for (const d of due) {
      await enqueueEmail(tx, d.email, "booking_reminder", { className: d.title, date: fmtDate(d.starts_at), time: fmtTime(d.starts_at), room: d.room_name });
      await tx`update app.bookings set reminder_sent_at = now() where id = ${d.id}`;
    }
    return due.length;
  });
}

/* ------------------------------------------------------------------ */
/* Schedule management (admin)                                        */
/* ------------------------------------------------------------------ */

export interface NewSessionInput {
  classTypeId?: string | null;
  eventId?: string | null;
  roomId: string;
  instructorId?: string | null;
  /** Local Sofia date and time, e.g. "2027-01-15" and "18:30". */
  date: string;
  time: string;
  durationMin: number;
  capacity: number;
  repeatWeeks?: number;
}

/** Creates one session, or one per week; all or nothing. Times are Sofia local time. */
export async function createSessions(sql: Sql, ctx: Ctx, input: NewSessionInput): Promise<{ ok: true; ids: string[] } | Fail> {
  if (!isIsoDay(input.date) || !isTime(input.time)) return fail("validation", "Въведете валидни дата и час.");
  if (!isUuid(input.roomId)) return fail("validation", "Изберете зала.");
  if ((input.classTypeId ? 1 : 0) + (input.eventId ? 1 : 0) !== 1) return fail("validation", "Изберете клас или събитие.");
  if (!(input.durationMin >= 15 && input.durationMin <= 720)) return fail("validation", "Продължителността трябва да е между 15 и 720 минути.");
  if (!(input.capacity >= 1 && input.capacity <= 500)) return fail("validation", "Местата трябва да са между 1 и 500.");
  const weeks = Math.min(Math.max(1, Math.floor(input.repeatWeeks ?? 1)), 26);
  try {
    return await withTx(sql, async (tx) => {
      const [room] = await tx<{ capacity: number }[]>`select capacity from app.rooms where id = ${input.roomId}`;
      if (!room) return fail("validation", "Залата не е намерена.");
      if (input.capacity > room.capacity) return fail("validation", `Залата побира най-много ${room.capacity} души.`);
      const ids: string[] = [];
      for (let w = 0; w < weeks; w++) {
        const [row] = await tx<{ id: string }[]>`
          insert into app.class_sessions (class_type_id, event_id, room_id, instructor_id, starts_at, ends_at, capacity)
          select ${input.classTypeId ?? null}, ${input.eventId ?? null}, ${input.roomId}, ${input.instructorId || null},
            t, t + make_interval(mins => ${input.durationMin}), ${input.capacity}
          from (select ((${input.date}::date + ${w * 7}::int) + ${input.time}::time) at time zone 'Europe/Sofia' as t) x
          returning id`;
        ids.push(row.id);
      }
      await writeAudit(tx, ctx, {
        action: "session.create",
        targetType: "class_session",
        targetId: ids[0],
        data: { class_type_id: input.classTypeId ?? null, event_id: input.eventId ?? null, room_id: input.roomId, instructor_id: input.instructorId ?? null, date: input.date, time: input.time, duration_min: input.durationMin, capacity: input.capacity, weeks },
      });
      return { ok: true as const, ids };
    });
  } catch (e) {
    return mapScheduleError(e);
  }
}

export function mapScheduleError(e: unknown): Fail {
  const c = pgConstraint(e);
  if (c === "class_sessions_room_overlap") return fail("room_busy", "Залата вече е заета по това време.", 409);
  if (c === "class_sessions_instructor_overlap") return fail("instructor_busy", "Инструкторът вече има час по това време.", 409);
  throw e;
}

export async function updateSessionDetails(
  sql: Sql,
  ctx: Ctx,
  sessionId: unknown,
  input: { capacity: number; instructorId: string | null; roomId: string; date: string; time: string; durationMin: number },
): Promise<{ ok: true } | Fail> {
  if (!isUuid(sessionId)) return fail("not_found", "Часът не е намерен.", 404);
  if (!isIsoDay(input.date) || !isTime(input.time)) return fail("validation", "Въведете валидни дата и час.");
  if (!isUuid(input.roomId)) return fail("validation", "Изберете зала.");
  if (!(input.durationMin >= 15 && input.durationMin <= 720)) return fail("validation", "Продължителността трябва да е между 15 и 720 минути.");
  if (!(input.capacity >= 1 && input.capacity <= 500)) return fail("validation", "Местата трябва да са между 1 и 500.");
  try {
    return await withTx(sql, async (tx) => {
      const [before] = await tx<{ capacity: number; instructor_id: string | null; room_id: string; starts_at: Date; ends_at: Date }[]>`
        select capacity, instructor_id, room_id, starts_at, ends_at from app.class_sessions where id = ${sessionId} for update`;
      if (!before) return fail("not_found", "Часът не е намерен.", 404);
      const [{ taken }] = await tx<{ taken: number }[]>`select count(*)::int as taken from app.bookings where session_id = ${sessionId} and status = 'confirmed'`;
      if (input.capacity < taken) return fail("capacity", `Вече има ${taken} записани – местата не може да са по-малко.`);
      const [after] = await tx<{ capacity: number; instructor_id: string | null; room_id: string; starts_at: Date; ends_at: Date }[]>`
        update app.class_sessions set capacity = ${input.capacity}, instructor_id = ${input.instructorId || null}, room_id = ${input.roomId},
          starts_at = (${input.date}::date + ${input.time}::time) at time zone 'Europe/Sofia',
          ends_at = ((${input.date}::date + ${input.time}::time) at time zone 'Europe/Sofia') + make_interval(mins => ${input.durationMin})
        where id = ${sessionId}
        returning capacity, instructor_id, room_id, starts_at, ends_at`;
      // Keep the bookings' copied time range in step with the session.
      await tx`update app.bookings set during = tstzrange(${after.starts_at}::timestamptz, ${after.ends_at}::timestamptz, '[)') where session_id = ${sessionId}`;
      const { auditDiff } = await import("@/lib/security/core");
      await writeAudit(tx, ctx, {
        action: "session.update",
        targetType: "class_session",
        targetId: sessionId,
        data: auditDiff(
          { ...before, starts_at: new Date(before.starts_at).toISOString(), ends_at: new Date(before.ends_at).toISOString() },
          { ...after, starts_at: new Date(after.starts_at).toISOString(), ends_at: new Date(after.ends_at).toISOString() },
        ),
      });
      if (after.capacity > before.capacity) await promoteWaitlist(tx, ctx, sessionId);
      return { ok: true as const };
    });
  } catch (e) {
    const c = pgConstraint(e);
    if (c === "bookings_customer_overlap") return fail("customer_overlap", "Някой от записаните вече има друг час по новото време.", 409);
    return mapScheduleError(e);
  }
}
