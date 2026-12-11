import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bookSession, cancelBooking, cancelClassSession, createSessions, listSessions, myBookings, sendReminders, updateSessionDetails } from "@/lib/booking/service";
import { activateMembership, requestMembership, myMemberships, cancelMembership } from "@/lib/booking/memberships";
import { deleteAccount } from "@/lib/auth/service";
import { GOOD_PASSWORD, closeSql, ctx, hoursFrom, makeClassType, makeInstructor, makePlan, makeRoom, makeSession, makeUser, resetData, testSql } from "./helpers";

const sql = testSql();
afterAll(closeSql);
beforeEach(() => resetData(sql));

const NOW = new Date("2027-03-01T10:00:00Z");
const c = ctx();

async function status(bookingId: string) {
  const [b] = await sql<{ status: string }[]>`select status from app.bookings where id = ${bookingId}`;
  return b.status;
}
async function templates() {
  return (await sql<{ template: string }[]>`select template from app.email_outbox order by id`).map((r) => r.template);
}

describe("booking a class", () => {
  it("confirms while there are places, then puts people on the waiting list in order", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), capacity: 2 });
    const users = await Promise.all([1, 2, 3, 4].map(() => makeUser(sql)));
    const results = [];
    for (const u of users) results.push(await bookSession(sql, c, u.id, session, NOW));
    expect(results.map((r) => r.ok && r.status)).toEqual(["confirmed", "confirmed", "waitlisted", "waitlisted"]);
    expect(results.map((r) => (r.ok && r.status === "waitlisted" ? r.position : null))).toEqual([null, null, 1, 2]);
    expect(await templates()).toEqual(["booking_confirmed", "booking_confirmed", "booking_waitlisted", "booking_waitlisted"]);
    const [view] = await listSessions(sql, { from: NOW, to: hoursFrom(NOW, 100), userId: users[2].id });
    expect(view).toMatchObject({ confirmed: 2, waitlisted: 2, my_status: "waitlisted" });
  });

  it("never overbooks: 25 parallel requests for 5 places → exactly 5 confirmed", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), capacity: 5 });
    const users = await Promise.all(Array.from({ length: 25 }, () => makeUser(sql)));
    const results = await Promise.all(users.map((u) => bookSession(sql, ctx(), u.id, session, NOW)));
    const confirmed = results.filter((r) => r.ok && r.status === "confirmed").length;
    const waitlisted = results.filter((r) => r.ok && r.status === "waitlisted").length;
    const [{ n }] = await sql`select count(*)::int as n from app.bookings where session_id = ${session} and status = 'confirmed'`;
    expect(n).toBe(5);
    expect(confirmed).toBe(5);
    expect(confirmed + waitlisted + results.filter((r) => !r.ok).length).toBe(25);
  });

  it("when a customer deletes their account, their place goes to the first person waiting", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(new Date(), 48), capacity: 1 });
    const [a, b] = await Promise.all([makeUser(sql), makeUser(sql)]);
    const ra = await bookSession(sql, c, a.id, session);
    const rb = await bookSession(sql, c, b.id, session);
    expect(ra.ok && rb.ok && rb.status).toBe("waitlisted");
    expect((await deleteAccount(sql, c, a.id, GOOD_PASSWORD)).ok).toBe(true);
    if (ra.ok && rb.ok) {
      expect(await status(ra.bookingId)).toBe("cancelled");
      expect(await status(rb.bookingId)).toBe("confirmed");
    }
  });

  it("the same person can't book the same class twice", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    const u = await makeUser(sql);
    expect((await bookSession(sql, c, u.id, session, NOW)).ok).toBe(true);
    const again = await bookSession(sql, c, u.id, session, NOW);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toBe("already_booked");
  });

  it("a customer can't be in two classes that overlap in time (touching is fine)", async () => {
    const u = await makeUser(sql);
    const a = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), minutes: 60 });
    const overlapping = await makeSession(sql, { startsAt: hoursFrom(NOW, 48.5), minutes: 60 });
    const back2back = await makeSession(sql, { startsAt: hoursFrom(NOW, 49), minutes: 60 });
    expect((await bookSession(sql, c, u.id, a, NOW)).ok).toBe(true);
    const r = await bookSession(sql, c, u.id, overlapping, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("overlap");
    expect((await bookSession(sql, c, u.id, back2back, NOW)).ok).toBe(true);
  });

  it("the database itself blocks overlapping confirmed bookings (bypassing the service)", async () => {
    const u = await makeUser(sql);
    const a = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    const b = await makeSession(sql, { startsAt: hoursFrom(NOW, 48.25) });
    await sql`insert into app.bookings (session_id, user_id, status, during) values (${a}, ${u.id}, 'confirmed', 'empty')`;
    await expect(sql`insert into app.bookings (session_id, user_id, status, during) values (${b}, ${u.id}, 'confirmed', 'empty')`).rejects.toThrow(/bookings_customer_overlap/);
  });

  it("the database itself refuses a booking over capacity", async () => {
    const s = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), capacity: 1 });
    const [u1, u2] = [await makeUser(sql), await makeUser(sql)];
    await sql`insert into app.bookings (session_id, user_id, status, during) values (${s}, ${u1.id}, 'confirmed', 'empty')`;
    await expect(sql`insert into app.bookings (session_id, user_id, status, during) values (${s}, ${u2.id}, 'confirmed', 'empty')`).rejects.toThrow(/session_full/);
  });

  it.each([
    ["a class that already started", -1, "started"],
    ["an unknown id", null, "not_found"],
  ])("rejects %s", async (_n, offset, error) => {
    const u = await makeUser(sql);
    const id = offset === null ? "00000000-0000-0000-0000-000000000000" : await makeSession(sql, { startsAt: hoursFrom(NOW, offset) });
    const r = await bookSession(sql, c, u.id, id, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(error);
  });

  it("rejects malformed ids without touching the database", async () => {
    const u = await makeUser(sql);
    for (const bad of ["1 or 1=1", "", null, 42, "'; drop table app.users; --"]) {
      const r = await bookSession(sql, c, u.id, bad, NOW);
      expect(r.ok).toBe(false);
    }
    expect((await sql`select count(*)::int as n from app.users`)[0].n).toBe(1);
  });
});

describe("cancelling and the waiting list", () => {
  it("cancelling a confirmed place promotes the first person waiting and emails them", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), capacity: 1 });
    const [a, b, d] = [await makeUser(sql), await makeUser(sql), await makeUser(sql)];
    const ra = await bookSession(sql, c, a.id, session, NOW);
    const rb = await bookSession(sql, c, b.id, session, NOW);
    const rd = await bookSession(sql, c, d.id, session, NOW);
    if (!ra.ok || !rb.ok || !rd.ok) throw new Error();
    expect((await cancelBooking(sql, c, { userId: a.id, isAdmin: false }, ra.bookingId, NOW)).ok).toBe(true);
    expect(await status(rb.bookingId)).toBe("confirmed");
    expect(await status(rd.bookingId)).toBe("waitlisted");
    expect(await templates()).toContain("booking_promoted");
    const actions = (await sql`select action from app.audit_log order by id`).map((r) => r.action);
    expect(actions).toContain("booking.promoted");
  });

  it("skips a waiting person who meanwhile booked something at the same time", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), capacity: 1 });
    const other = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    const [a, b, d] = [await makeUser(sql), await makeUser(sql), await makeUser(sql)];
    const ra = await bookSession(sql, c, a.id, session, NOW);
    const rb = await bookSession(sql, c, b.id, session, NOW);
    const rd = await bookSession(sql, c, d.id, session, NOW);
    await bookSession(sql, c, b.id, other, NOW);
    if (!ra.ok || !rb.ok || !rd.ok) throw new Error();
    await cancelBooking(sql, c, { userId: a.id, isAdmin: false }, ra.bookingId, NOW);
    expect(await status(rb.bookingId)).toBe("waitlisted");
    expect(await status(rd.bookingId)).toBe("confirmed");
  });

  it("someone else's booking can't be cancelled by a customer", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    const [a, b] = [await makeUser(sql), await makeUser(sql)];
    const ra = await bookSession(sql, c, a.id, session, NOW);
    if (!ra.ok) throw new Error();
    const r = await cancelBooking(sql, c, { userId: b.id, isAdmin: false }, ra.bookingId, NOW);
    expect(r.ok).toBe(false);
    expect(await status(ra.bookingId)).toBe("confirmed");
  });

  it("can't cancel after the start; can't cancel twice", async () => {
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 1) });
    const u = await makeUser(sql);
    const r = await bookSession(sql, c, u.id, session, NOW);
    if (!r.ok) throw new Error();
    expect((await cancelBooking(sql, c, { userId: u.id, isAdmin: false }, r.bookingId, hoursFrom(NOW, 2))).ok).toBe(false);
    expect((await cancelBooking(sql, c, { userId: u.id, isAdmin: false }, r.bookingId, NOW)).ok).toBe(true);
    expect((await cancelBooking(sql, c, { userId: u.id, isAdmin: false }, r.bookingId, NOW)).ok).toBe(false);
  });

  it("admin cancelling a whole class cancels everyone, returns visits and emails", async () => {
    const plan = await makePlan(sql, { visits: 8 });
    const session = await makeSession(sql, { startsAt: hoursFrom(NOW, 48), capacity: 1 });
    const [a, b] = [await makeUser(sql), await makeUser(sql)];
    const m = await requestMembership(sql, c, a.id, plan);
    if (!m.ok) throw new Error();
    await activateMembership(sql, c, m.id, "2027-03-01");
    await bookSession(sql, c, a.id, session, NOW);
    await bookSession(sql, c, b.id, session, NOW);
    const r = await cancelClassSession(sql, c, session, "Болен инструктор");
    expect(r.ok && r.affected).toBe(2);
    const [mem] = await myMemberships(sql, a.id);
    expect(mem.visits_used).toBe(0);
    expect((await templates()).filter((t) => t === "session_cancelled")).toHaveLength(2);
    const view = await listSessions(sql, { from: NOW, to: hoursFrom(NOW, 100) });
    expect(view).toHaveLength(0);
  });
});

describe("visit cards", () => {
  async function activeCard(userId: string, opts: Parameters<typeof makePlan>[1] = {}, startsOn = "2027-03-01") {
    const plan = await makePlan(sql, opts);
    const m = await requestMembership(sql, c, userId, plan);
    if (!m.ok) throw new Error(m.message);
    const a = await activateMembership(sql, c, m.id, startsOn);
    if (!a.ok) throw new Error(a.message);
    return m.id;
  }

  it("a requested card is not used until an admin activates it", async () => {
    const u = await makeUser(sql);
    const plan = await makePlan(sql, { visits: 4 });
    await requestMembership(sql, c, u.id, plan);
    const s = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    await bookSession(sql, c, u.id, s, NOW);
    const [b] = await sql`select membership_id from app.bookings`;
    expect(b.membership_id).toBeNull();
    expect((await requestMembership(sql, c, u.id, plan)).ok).toBe(false);
  });

  it("uses a visit; early cancel returns it; late cancel (< 12 h) keeps it used", async () => {
    const u = await makeUser(sql);
    const id = await activeCard(u.id, { visits: 2 });
    const early = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    const late = await makeSession(sql, { startsAt: hoursFrom(NOW, 11) });
    const r1 = await bookSession(sql, c, u.id, early, NOW);
    const r2 = await bookSession(sql, c, u.id, late, NOW);
    if (!r1.ok || !r2.ok) throw new Error();
    const used = async () => (await sql`select visits_used from app.memberships where id = ${id}`)[0].visits_used;
    expect(await used()).toBe(2);
    const c1 = await cancelBooking(sql, c, { userId: u.id, isAdmin: false }, r1.bookingId, NOW);
    expect(c1.ok && c1.refunded).toBe(true);
    const c2 = await cancelBooking(sql, c, { userId: u.id, isAdmin: false }, r2.bookingId, NOW);
    expect(c2.ok && c2.late && !c2.refunded).toBe(true);
    expect(await used()).toBe(1);
  });

  it("an empty card isn't used; the booking is still made (pay at the studio)", async () => {
    const u = await makeUser(sql);
    await activeCard(u.id, { visits: 1 });
    const s1 = await makeSession(sql, { startsAt: hoursFrom(NOW, 24) });
    const s2 = await makeSession(sql, { startsAt: hoursFrom(NOW, 48) });
    await bookSession(sql, c, u.id, s1, NOW);
    await bookSession(sql, c, u.id, s2, NOW);
    const rows = await sql`select membership_id from app.bookings order by created_at`;
    expect(rows[0].membership_id).not.toBeNull();
    expect(rows[1].membership_id).toBeNull();
  });

  it("an unlimited card never runs out; a card isn't used outside its dates", async () => {
    const u = await makeUser(sql);
    await activeCard(u.id, { kind: "unlimited", days: 10 }, "2027-03-01");
    const inside = await makeSession(sql, { startsAt: new Date("2027-03-10T17:00:00Z") });
    const outside = await makeSession(sql, { startsAt: new Date("2027-03-11T17:00:00Z") });
    await bookSession(sql, c, u.id, inside, NOW);
    await bookSession(sql, c, u.id, outside, NOW);
    const rows = await sql`select membership_id from app.bookings b join app.class_sessions s on s.id = b.session_id order by s.starts_at`;
    expect(rows[0].membership_id).not.toBeNull();
    expect(rows[1].membership_id).toBeNull();
  });

  it("only requested cards can be activated; cancelled cards stop being used", async () => {
    const u = await makeUser(sql);
    const id = await activeCard(u.id);
    expect((await activateMembership(sql, c, id)).ok).toBe(false);
    expect((await cancelMembership(sql, c, id)).ok).toBe(true);
    const s = await makeSession(sql, { startsAt: hoursFrom(NOW, 24) });
    await bookSession(sql, c, u.id, s, NOW);
    expect((await sql`select membership_id from app.bookings`)[0].membership_id).toBeNull();
  });
});

describe("schedule management", () => {
  it("creates weekly sessions in Sofia time (winter and summer offsets)", async () => {
    const room = await makeRoom(sql, 20);
    const ct = await makeClassType(sql);
    const r = await createSessions(sql, c, { classTypeId: ct, roomId: room, date: "2027-03-22", time: "18:30", durationMin: 60, capacity: 12, repeatWeeks: 2 });
    expect(r.ok).toBe(true);
    const rows = await sql<{ starts_at: Date }[]>`select starts_at from app.class_sessions order by starts_at`;
    expect(rows.map((x) => new Date(x.starts_at).toISOString())).toEqual(["2027-03-22T16:30:00.000Z", "2027-03-29T15:30:00.000Z"]);
  });

  it("a room can't host two classes at once; an instructor can't teach two at once", async () => {
    const [room1, room2] = [await makeRoom(sql), await makeRoom(sql)];
    const ins = await makeInstructor(sql);
    const ct = await makeClassType(sql);
    const base = { classTypeId: ct, date: "2027-04-05", time: "18:00", durationMin: 60, capacity: 10 };
    expect((await createSessions(sql, c, { ...base, roomId: room1, instructorId: ins })).ok).toBe(true);
    const sameRoom = await createSessions(sql, c, { ...base, roomId: room1, time: "18:30" });
    expect(!sameRoom.ok && sameRoom.error).toBe("room_busy");
    const sameInstructor = await createSessions(sql, c, { ...base, roomId: room2, instructorId: ins, time: "18:45" });
    expect(!sameInstructor.ok && sameInstructor.error).toBe("instructor_busy");
    expect((await createSessions(sql, c, { ...base, roomId: room1, time: "19:00" })).ok).toBe(true);
  });

  it("a repeat that clashes in any week creates nothing (all or nothing)", async () => {
    const room = await makeRoom(sql);
    const ct = await makeClassType(sql);
    await createSessions(sql, c, { classTypeId: ct, roomId: room, date: "2027-04-19", time: "10:00", durationMin: 60, capacity: 10 });
    const r = await createSessions(sql, c, { classTypeId: ct, roomId: room, date: "2027-04-05", time: "10:00", durationMin: 60, capacity: 10, repeatWeeks: 4 });
    expect(r.ok).toBe(false);
    expect((await sql`select count(*)::int as n from app.class_sessions`)[0].n).toBe(1);
  });

  it.each([
    [{ capacity: 0 }, "validation"],
    [{ capacity: 25 }, "validation"],
    [{ durationMin: 10 }, "validation"],
    [{ date: "2027-13-45" }, null],
    [{ time: "25:99" }, null],
  ])("rejects invalid input %o", async (over, error) => {
    const room = await makeRoom(sql, 20);
    const ct = await makeClassType(sql);
    const r = await createSessions(sql, c, { classTypeId: ct, roomId: room, date: "2027-04-05", time: "10:00", durationMin: 60, capacity: 10, ...over }).catch(() => ({ ok: false as const, error: null }));
    expect(r.ok).toBe(false);
    if (error && !r.ok) expect(r.error).toBe(error);
  });

  it("raising capacity promotes waiting people; lowering below bookings is refused", async () => {
    const room = await makeRoom(sql, 30);
    const s = await makeSession(sql, { startsAt: new Date("2027-04-05T15:00:00Z"), capacity: 1, roomId: room });
    const [a, b] = [await makeUser(sql), await makeUser(sql)];
    await bookSession(sql, c, a.id, s, NOW);
    const rb = await bookSession(sql, c, b.id, s, NOW);
    if (!rb.ok) throw new Error();
    const base = { instructorId: null, roomId: room, date: "2027-04-05", time: "18:00", durationMin: 60 };
    expect((await updateSessionDetails(sql, c, s, { ...base, capacity: 2 })).ok).toBe(true);
    expect(await status(rb.bookingId)).toBe("confirmed");
    expect((await updateSessionDetails(sql, c, s, { ...base, capacity: 1 })).ok).toBe(false);
  });
});

describe("customer views and reminders", () => {
  it("splits upcoming and history and shows the waiting position", async () => {
    const u = await makeUser(sql);
    const other = await makeUser(sql);
    const full = await makeSession(sql, { startsAt: hoursFrom(new Date(), 48), capacity: 1 });
    await bookSession(sql, c, other.id, full, new Date());
    await bookSession(sql, c, u.id, full, new Date());
    const past = await makeSession(sql, { startsAt: hoursFrom(new Date(), -48) });
    await sql`insert into app.bookings (session_id, user_id, status, during) values (${past}, ${u.id}, 'attended', 'empty')`;
    const r = await myBookings(sql, u.id);
    expect(r.upcoming).toHaveLength(1);
    expect(r.upcoming[0]).toMatchObject({ status: "waitlisted", position: 1 });
    expect(r.history).toHaveLength(1);
  });

  it("sends one reminder for classes in the next 24 hours", async () => {
    const u = await makeUser(sql);
    const soon = await makeSession(sql, { startsAt: hoursFrom(NOW, 20) });
    const later = await makeSession(sql, { startsAt: hoursFrom(NOW, 40) });
    await bookSession(sql, c, u.id, soon, NOW);
    await bookSession(sql, c, u.id, later, NOW);
    expect(await sendReminders(sql, NOW)).toBe(1);
    expect(await sendReminders(sql, NOW)).toBe(0);
  });
});
