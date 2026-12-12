/** Visit cards and subscriptions. Paid at the studio; an admin activates them. */
import { writeAudit, type Ctx } from "@/lib/audit";
import { withTx, type Sql } from "@/lib/db";
import { enqueueEmail } from "@/lib/email/outbox";
import { fmtEur, fmtShortDate, sofiaDay } from "@/lib/format";
import type { Fail } from "@/lib/auth/service";
import { isUuid } from "./service";

export interface Plan {
  id: string;
  name: string;
  kind: "single" | "pack" | "unlimited";
  visits: number | null;
  validity_days: number;
  price_cents: number;
  description: string;
  highlight: boolean;
  active: boolean;
  sort: number;
}

export interface MembershipView {
  id: string;
  user_id: string;
  plan_id: string;
  plan_name: string;
  kind: Plan["kind"];
  status: "requested" | "active" | "expired" | "cancelled";
  visits_total: number | null;
  visits_used: number;
  price_cents: number;
  starts_on: string | null;
  ends_on: string | null;
  created_at: Date;
  user_name?: string;
  user_email?: string;
}

function fail(error: string, message: string, status = 400): Fail {
  return { ok: false, error, message, status };
}

export async function listPlans(sql: Sql, onlyActive = true): Promise<Plan[]> {
  return sql<Plan[]>`
    select id, name, kind, visits, validity_days, price_cents, description, highlight, active, sort
    from app.plans where ${!onlyActive} or active order by sort, price_cents`;
}

/** "active" cards whose end date has passed are shown (and stored) as expired. */
export async function expireMemberships(sql: Sql, now: Date = new Date()): Promise<number> {
  const r = await sql`update app.memberships set status = 'expired' where status = 'active' and ends_on < ${sofiaDay(now)}::date`;
  return r.count;
}

export async function myMemberships(sql: Sql, userId: string): Promise<MembershipView[]> {
  await expireMemberships(sql);
  return sql<MembershipView[]>`
    select m.id, m.user_id, m.plan_id, p.name as plan_name, p.kind, m.status, m.visits_total, m.visits_used,
      m.price_cents, m.starts_on::text, m.ends_on::text, m.created_at
    from app.memberships m join app.plans p on p.id = m.plan_id
    where m.user_id = ${userId}
    order by (m.status = 'active') desc, (m.status = 'requested') desc, m.created_at desc`;
}

export async function requestMembership(sql: Sql, ctx: Ctx, userId: string, planId: unknown): Promise<{ ok: true; id: string } | Fail> {
  if (!isUuid(planId)) return fail("not_found", "Картата не е намерена.", 404);
  return withTx(sql, async (tx) => {
    const [plan] = await tx<Plan[]>`select * from app.plans where id = ${planId} and active`;
    if (!plan) return fail("not_found", "Картата не е намерена.", 404);
    const [pending] = await tx`select 1 from app.memberships where user_id = ${userId} and plan_id = ${planId} and status = 'requested'`;
    if (pending) return fail("already_requested", "Вече имате заявка за тази карта. Платете на рецепцията, за да я активираме.", 409);
    const [m] = await tx<{ id: string }[]>`
      insert into app.memberships (user_id, plan_id, status, visits_total, price_cents)
      values (${userId}, ${planId}, 'requested', ${plan.visits}, ${plan.price_cents}) returning id`;
    await writeAudit(tx, ctx, { action: "membership.request", targetType: "membership", targetId: m.id, data: { plan_id: planId, price_cents: plan.price_cents } });
    const [u] = await tx<{ email: string }[]>`select email from app.users where id = ${userId}`;
    await enqueueEmail(tx, u.email, "membership_requested", { planName: plan.name, price: fmtEur(plan.price_cents) });
    return { ok: true as const, id: m.id };
  });
}

/** Admin: activate a requested card (after payment at the studio), from a given day. */
export async function activateMembership(sql: Sql, ctx: Ctx, membershipId: unknown, startsOn?: string): Promise<{ ok: true } | Fail> {
  if (!isUuid(membershipId)) return fail("not_found", "Картата не е намерена.", 404);
  const start = startsOn && /^\d{4}-\d{2}-\d{2}$/.test(startsOn) ? startsOn : sofiaDay(new Date());
  return withTx(sql, async (tx) => {
    const [m] = await tx<{ status: string; validity_days: number; plan_name: string; email: string }[]>`
      select m.status, p.validity_days, p.name as plan_name, u.email
      from app.memberships m join app.plans p on p.id = m.plan_id join app.users u on u.id = m.user_id
      where m.id = ${membershipId} for update of m`;
    if (!m) return fail("not_found", "Картата не е намерена.", 404);
    if (m.status !== "requested") return fail("not_requested", "Само заявени карти могат да бъдат активирани.", 409);
    const [after] = await tx<{ starts_on: string; ends_on: string }[]>`
      update app.memberships set status = 'active', activated_at = now(),
        starts_on = ${start}::date, ends_on = ${start}::date + ${m.validity_days - 1}::int
      where id = ${membershipId} returning starts_on::text, ends_on::text`;
    await writeAudit(tx, ctx, {
      action: "membership.activate",
      targetType: "membership",
      targetId: membershipId,
      data: { status: { from: "requested", to: "active" }, starts_on: after.starts_on, ends_on: after.ends_on },
    });
    await enqueueEmail(tx, m.email, "membership_activated", { planName: m.plan_name, startsOn: fmtShortDate(after.starts_on), endsOn: fmtShortDate(after.ends_on) });
    return { ok: true as const };
  });
}

/** Admin: sell a card directly at the desk (created active). */
export async function createActiveMembership(sql: Sql, ctx: Ctx, userId: unknown, planId: unknown, startsOn?: string): Promise<{ ok: true; id: string } | Fail> {
  if (!isUuid(userId) || !isUuid(planId)) return fail("validation", "Изберете клиент и карта.");
  const r = await requestMembership(sql, { ...ctx }, userId, planId);
  if (!r.ok) return r;
  const a = await activateMembership(sql, ctx, r.id, startsOn);
  return a.ok ? { ok: true, id: r.id } : a;
}

export async function cancelMembership(sql: Sql, ctx: Ctx, membershipId: unknown): Promise<{ ok: true } | Fail> {
  if (!isUuid(membershipId)) return fail("not_found", "Картата не е намерена.", 404);
  return withTx(sql, async (tx) => {
    const [m] = await tx<{ status: string }[]>`select status from app.memberships where id = ${membershipId} for update`;
    if (!m) return fail("not_found", "Картата не е намерена.", 404);
    if (m.status === "cancelled" || m.status === "expired") return fail("inactive", "Картата вече не е активна.", 409);
    await tx`update app.memberships set status = 'cancelled' where id = ${membershipId}`;
    await writeAudit(tx, ctx, { action: "membership.cancel", targetType: "membership", targetId: membershipId, data: { status: { from: m.status, to: "cancelled" } } });
    return { ok: true as const };
  });
}

export async function listMemberships(sql: Sql, status: string | null): Promise<MembershipView[]> {
  await expireMemberships(sql);
  return sql<MembershipView[]>`
    select m.id, m.user_id, m.plan_id, p.name as plan_name, p.kind, m.status, m.visits_total, m.visits_used,
      m.price_cents, m.starts_on::text, m.ends_on::text, m.created_at, u.full_name as user_name, u.email as user_email
    from app.memberships m join app.plans p on p.id = m.plan_id join app.users u on u.id = m.user_id
    where ${status}::text is null or m.status = ${status}
    order by (m.status = 'requested') desc, m.created_at desc limit 300`;
}
