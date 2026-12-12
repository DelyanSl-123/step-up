import postgres from "postgres";

export type Sql = postgres.Sql | postgres.TransactionSql;

const globalForDb = globalThis as unknown as { __stepupSql?: postgres.Sql };

/** One pooled client per server process. Every query is parameterized by postgres.js. */
export function db(): postgres.Sql {
  if (!globalForDb.__stepupSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalForDb.__stepupSql = createSql(url);
  }
  return globalForDb.__stepupSql;
}

export function createSql(url: string, max = 10): postgres.Sql {
  return postgres(url, {
    max,
    prepare: false, // works with Supabase's transaction pooler (port 6543) too
    connection: { search_path: "app,public,extensions", timezone: "UTC" },
    onnotice: () => {},
    types: {
      // Return bigint as number (ids and counts stay well below 2^53).
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}

/** Runs fn inside a transaction, joining the current one if sql already is a transaction. */
export async function withTx<T>(sql: Sql, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  if ("savepoint" in sql) return fn(sql as postgres.TransactionSql);
  return (sql as postgres.Sql).begin((tx) => fn(tx)) as Promise<T>;
}

/** Postgres error helpers. */
export function pgErrorCode(e: unknown): string | undefined {
  return typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : undefined;
}
export function pgConstraint(e: unknown): string | undefined {
  return typeof e === "object" && e && "constraint_name" in e
    ? String((e as { constraint_name: unknown }).constraint_name)
    : undefined;
}
export function pgMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
