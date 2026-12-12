import postgres from "postgres";
import { runMigrations } from "../../src/lib/migrate";

/** Fresh schema for every run: drop and migrate the test database. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set (e.g. postgres://postgres:postgres@localhost:5432/stepup_test)");
  if (!/test/.test(url)) throw new Error("Refusing to reset a database whose URL does not contain 'test'");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  await sql.unsafe("drop schema if exists app cascade; drop table if exists public.stepup_migrations;");
  await runMigrations(sql);
  await sql.end();
}
