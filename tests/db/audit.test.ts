import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { purgeAuditLog, verifyAuditChain, writeAudit } from "@/lib/audit";
import { login, register } from "@/lib/auth/service";
import { withTx } from "@/lib/db";
import { auditDiff } from "@/lib/security/core";
import { GOOD_PASSWORD, closeSql, ctx, deps, makeUser, resetData, testSql } from "./helpers";

const sql = testSql();
afterAll(closeSql);
beforeEach(() => resetData(sql));

describe("audit log", () => {
  it("the hash chain verifies, and editing one row points at that row", async () => {
    for (let i = 0; i < 5; i++) await writeAudit(sql, ctx(), { action: "test.step", data: { i } });
    expect(await verifyAuditChain(sql)).toMatchObject({ ok: true, checked: 5 });
    const [third] = await sql`select id from app.audit_log order by id offset 2 limit 1`;
    await sql.unsafe("alter table app.audit_log disable trigger audit_log_guard");
    await sql`update app.audit_log set data = '{"i": 99}' where id = ${third.id}`;
    await sql.unsafe("alter table app.audit_log enable trigger audit_log_guard");
    expect(await verifyAuditChain(sql)).toMatchObject({ ok: false, brokenId: third.id });
  });

  it("deleting a row from the middle is detected", async () => {
    for (let i = 0; i < 4; i++) await writeAudit(sql, ctx(), { action: "test.step", data: { i } });
    const [second] = await sql`select id from app.audit_log order by id offset 1 limit 1`;
    await sql.unsafe("alter table app.audit_log disable trigger audit_log_guard");
    await sql`delete from app.audit_log where id = ${second.id}`;
    await sql.unsafe("alter table app.audit_log enable trigger audit_log_guard");
    expect((await verifyAuditChain(sql)).ok).toBe(false);
  });

  it("50 parallel writers don't break the chain", async () => {
    await Promise.all(Array.from({ length: 50 }, (_, i) => writeAudit(sql, ctx(), { action: "test.parallel", data: { i } })));
    expect(await verifyAuditChain(sql)).toMatchObject({ ok: true, checked: 50 });
  });

  it("rows can't be updated or deleted by the application", async () => {
    await writeAudit(sql, ctx(), { action: "test.step" });
    await expect(sql`update app.audit_log set action = 'x'`).rejects.toThrow(/append-only/);
    await expect(sql`delete from app.audit_log`).rejects.toThrow(/retention job/);
  });

  it("a change and its record commit together: a failing log rolls the change back", async () => {
    const u = await makeUser(sql);
    await expect(
      withTx(sql, async (tx) => {
        await tx`update app.users set full_name = 'Променено Име' where id = ${u.id}`;
        await writeAudit(tx, ctx(), { action: "x".repeat(10), actorType: "nobody" as never });
      }),
    ).rejects.toThrow();
    const [row] = await sql`select full_name from app.users where id = ${u.id}`;
    expect(row.full_name).not.toBe("Променено Име");
  });

  it("never stores passwords, codes or tokens; masks personal data", async () => {
    const c = ctx();
    await register(sql, c, { email: "secret.person@example.com", fullName: "Таен Човек", phone: "+359888777666", password: GOOD_PASSWORD, acceptTerms: true, captchaToken: "pass" }, deps());
    await login(sql, ctx(), { email: "secret.person@example.com", password: "грешна парола тук" }, deps());
    await writeAudit(sql, c, { action: "test.redaction", data: { password: GOOD_PASSWORD, totp_code: "123456", captchaToken: "tok", email: "secret.person@example.com" } });
    const dump = JSON.stringify(await sql`select * from app.audit_log`);
    expect(dump).not.toContain(GOOD_PASSWORD);
    expect(dump).not.toContain("грешна парола тук");
    expect(dump).not.toContain("123456");
    expect(dump).not.toContain("secret.person@");
    expect(dump).not.toContain("+359888777666");
    expect(dump).toContain("s***@example.com");
    expect(dump).toContain("[redacted]");
  });

  it("an update logs only the changed fields with from → to", () => {
    const d = auditDiff({ name: "Зала 1", capacity: 20, description: "А" }, { name: "Зала 1", capacity: 25, description: "Б" });
    expect(d).toEqual({ capacity: { from: 20, to: 25 }, description: { from: "А", to: "Б" } });
  });

  it("retention deletes old rows, logs the purge and the chain still verifies", async () => {
    for (let i = 0; i < 3; i++) await writeAudit(sql, ctx(), { action: "test.old", data: { i } });
    await sql.unsafe("alter table app.audit_log disable trigger audit_log_guard");
    await sql`update app.audit_log set at = now() - interval '400 days'`;
    await sql.unsafe("alter table app.audit_log enable trigger audit_log_guard");
    // Re-hash after moving the dates, as if the rows had really been written back then.
    const { entryHash, rowToEntry, GENESIS } = await import("@/lib/audit");
    const rows = await sql`select * from app.audit_log order by id`;
    let prev = GENESIS;
    await sql.unsafe("alter table app.audit_log disable trigger audit_log_guard");
    for (const r of rows) {
      const h = entryHash(prev, rowToEntry(r as never));
      await sql`update app.audit_log set hash = ${h} where id = ${r.id}`;
      prev = h;
    }
    await sql.unsafe("alter table app.audit_log enable trigger audit_log_guard");
    await writeAudit(sql, ctx(), { action: "test.new" });
    expect(await purgeAuditLog(sql, 365)).toBe(3);
    const left = (await sql`select action from app.audit_log order by id`).map((r) => r.action);
    expect(left).toEqual(["test.new", "system.audit.purged"]);
    expect((await verifyAuditChain(sql)).ok).toBe(true);
  });
});
