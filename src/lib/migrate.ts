import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type postgres from "postgres";

/** Applies db/migrations/*.sql in name order, each once, each in its own transaction. */
export async function runMigrations(sql: postgres.Sql, dir = path.join(process.cwd(), "db", "migrations")): Promise<string[]> {
  await sql`create table if not exists public.stepup_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql<{ name: string }[]>`select name from public.stepup_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const text = await readFile(path.join(dir, f), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into public.stepup_migrations (name) values (${f})`;
    });
    applied.push(f);
  }
  return applied;
}
