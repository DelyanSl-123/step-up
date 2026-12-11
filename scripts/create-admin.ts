/**
 * Creates the first admin, or promotes an existing customer to admin.
 *
 *   npm run create-admin -- --email owner@studio.bg --name "Пламена Иванова"
 *
 * The password is asked for without echo (or read from ADMIN_PASSWORD, e.g. in CI).
 * The admin then signs in and must switch on 2FA before the admin panel opens.
 */
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { systemCtx, writeAudit } from "../src/lib/audit";
import { PASSWORD_MESSAGES, passwordProblems } from "../src/lib/auth/password";
import { createSql } from "../src/lib/db";
import { hashPassword } from "../src/lib/security/core";

const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string" } } });
const email = values.email?.trim().toLowerCase() ?? "";
const name = values.name?.trim() ?? "";
const url = process.env.DATABASE_URL;

function die(msg: string): never {
  console.error(msg);
  process.exit(1);
}
if (!url) die("DATABASE_URL is not set");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) die('Usage: npm run create-admin -- --email you@example.com --name "Full Name"');

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let asked = false;
    out._writeToOutput = (s: string) => {
      if (!asked) { out.output.write(s); asked = true; } else if (s.includes("\n")) out.output.write("\n");
    };
    rl.question(question, (answer) => { rl.close(); resolve(answer); });
  });
}

const sql = createSql(url, 1);
try {
  const [existing] = await sql<{ id: string; role: string }[]>`select id, role from app.users where email = ${email} and deleted_at is null`;
  if (existing) {
    await sql.begin(async (tx) => {
      await tx`update app.users set role = 'admin', updated_at = now() where id = ${existing.id}`;
      // New role → new session id: sign the user out everywhere.
      await tx`delete from app.sessions where user_id = ${existing.id}`;
      await writeAudit(tx, systemCtx(), { action: "admin.role.granted", targetType: "user", targetId: existing.id, data: { role: { from: existing.role, to: "admin" } } });
    });
    console.log(`${email} is now an admin. Sign in and switch on 2FA under Profile → Security.`);
  } else {
    if (name.length < 2) die('For a new account give --name "Full Name".');
    const password = process.env.ADMIN_PASSWORD ?? (await askHidden("Password (min 12 characters): "));
    const problems = passwordProblems(password, email);
    if (problems.length) die(problems.map((p) => PASSWORD_MESSAGES[p]).join("\n"));
    const hash = await hashPassword(password);
    await sql.begin(async (tx) => {
      const [u] = await tx<{ id: string }[]>`
        insert into app.users (email, password_hash, full_name, role) values (${email}, ${hash}, ${name}, 'admin') returning id`;
      await writeAudit(tx, systemCtx(), { action: "admin.created", targetType: "user", targetId: u.id, data: { email, full_name: name } });
    });
    console.log(`Admin ${email} created. Sign in at /vhod and switch on 2FA under Profile → Security.`);
  }
} finally {
  await sql.end();
}
