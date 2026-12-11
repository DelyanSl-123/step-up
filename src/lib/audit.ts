import { withTx, type Sql } from "@/lib/db";
import { redactForLog, sha256, type AuditEntry } from "@/lib/security/core";

/** Who is doing the step and from where; built once per request. */
export interface Ctx {
  requestId: string;
  ip: string | null;
  userAgent: string | null;
  actorType: AuditEntry["actorType"];
  actorId: string | null;
  sessionRef: string | null;
}

export interface AuditInput {
  action: string;
  result?: AuditEntry["result"];
  reason?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  data?: Record<string, unknown>;
  /** Override the actor for this record (e.g. the user found during login). */
  actorType?: AuditEntry["actorType"];
  actorId?: string | null;
}

export const GENESIS = "genesis";

export function systemCtx(requestId = `system-${Date.now()}`): Ctx {
  return { requestId, ip: null, userAgent: null, actorType: "system", actorId: null, sessionRef: null };
}

/** Stable JSON: object keys sorted at every level, so jsonb's key order can't break the chain. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export function entryHash(prevHash: string, entry: AuditEntry): string {
  return sha256(prevHash + stableStringify(entry));
}

/** Makes sure nothing secret is stored: top-level fields and nested diffs are redacted. */
export function safeData(data: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!data) return {};
  const out: Record<string, unknown> = {};
  const flat = redactForLog(data);
  for (const [k, v] of Object.entries(data)) {
    if (flat[k] === "[redacted]") {
      out[k] = "[redacted]"; // a secret stays hidden whatever its shape
    } else if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
      const o = v as Record<string, unknown>;
      if ("from" in o && "to" in o && Object.keys(o).length === 2) {
        // A diff entry { from, to }: redact both sides by the field's own name.
        out[k] = { from: redactForLog({ [k]: o.from })[k], to: redactForLog({ [k]: o.to })[k] };
      } else {
        out[k] = safeData(o);
      }
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 50).map((x) => (typeof x === "object" && x ? "[object]" : x));
    } else {
      out[k] = flat[k];
    }
  }
  return out;
}

/**
 * Appends one record. Runs inside the caller's transaction when given one, so a data
 * change and its record commit or fail together. An advisory lock serializes writers,
 * so two requests can never chain onto the same previous hash.
 */
export async function writeAudit(sql: Sql, ctx: Ctx, input: AuditInput): Promise<void> {
  await withTx(sql, async (tx) => {
    await tx`select pg_advisory_xact_lock(727001)`;
    const [last] = await tx<{ hash: string }[]>`select hash from app.audit_log order by id desc limit 1`;
    const entry = toEntry(ctx, input, new Date().toISOString());
    const hash = entryHash(last?.hash ?? GENESIS, entry);
    await tx`
      insert into app.audit_log
        (at, request_id, actor_type, actor_id, session_ref, ip, user_agent, action,
         target_type, target_id, result, reason, data, hash)
      values
        (${entry.at}, ${entry.requestId}, ${entry.actorType}, ${entry.actorId}, ${entry.sessionRef},
         ${entry.ip}, ${entry.userAgent}, ${entry.action}, ${entry.targetType}, ${entry.targetId},
         ${entry.result}, ${entry.reason}, ${tx.json(entry.data as never)}, ${hash})`;
  });
}

/**
 * For steps that change nothing (e.g. a failed login): never break the user's request
 * because logging failed; report it in the server log instead.
 */
export async function writeAuditSafe(sql: Sql, ctx: Ctx, input: AuditInput): Promise<void> {
  try {
    await writeAudit(sql, ctx, input);
  } catch (e) {
    console.error(JSON.stringify({ level: "error", msg: "audit write failed", action: input.action, requestId: ctx.requestId, error: e instanceof Error ? e.message : String(e) }));
  }
}

function toEntry(ctx: Ctx, input: AuditInput, at: string): AuditEntry {
  return {
    at,
    requestId: ctx.requestId.slice(0, 64),
    actorType: input.actorType ?? ctx.actorType,
    actorId: input.actorId !== undefined ? input.actorId : ctx.actorId,
    sessionRef: ctx.sessionRef,
    ip: ctx.ip,
    userAgent: ctx.userAgent ? ctx.userAgent.slice(0, 200) : null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    result: input.result ?? "success",
    reason: input.reason ?? null,
    data: safeData(input.data),
  };
}

export interface AuditRow {
  id: number;
  at: Date;
  request_id: string;
  actor_type: AuditEntry["actorType"];
  actor_id: string | null;
  session_ref: string | null;
  ip: string | null;
  user_agent: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  result: AuditEntry["result"];
  reason: string | null;
  data: Record<string, unknown>;
  hash: string;
}

export function rowToEntry(r: AuditRow): AuditEntry {
  return {
    at: new Date(r.at).toISOString(),
    requestId: r.request_id,
    actorType: r.actor_type,
    actorId: r.actor_id,
    sessionRef: r.session_ref,
    ip: r.ip,
    userAgent: r.user_agent,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    result: r.result,
    reason: r.reason,
    data: r.data,
  };
}

/**
 * Walks the whole chain in id order. Returns the id of the first row whose hash
 * doesn't match (edited, inserted or a row before it deleted), or null if intact.
 * After a retention purge the chain starts from the first remaining row's own hash.
 */
export async function verifyAuditChain(sql: Sql): Promise<{ ok: boolean; brokenId: number | null; checked: number }> {
  let prev: string | null = null;
  let checked = 0;
  let lastId = 0;
  for (;;) {
    const rows = await sql<AuditRow[]>`select * from app.audit_log where id > ${lastId} order by id limit 1000`;
    if (rows.length === 0) break;
    for (const r of rows) {
      if (prev === null) {
        // First remaining row: accept its stored predecessor if the log was purged.
        const fromGenesis = entryHash(GENESIS, rowToEntry(r));
        prev = fromGenesis === r.hash ? r.hash : await purgeAnchor(sql, r);
        if (prev === null) return { ok: false, brokenId: r.id, checked };
      } else {
        if (entryHash(prev, rowToEntry(r)) !== r.hash) return { ok: false, brokenId: r.id, checked };
        prev = r.hash;
      }
      checked++;
      lastId = r.id;
    }
  }
  return { ok: true, brokenId: null, checked };
}

/** After a purge, the purge record stores the hash of the last deleted row. */
async function purgeAnchor(sql: Sql, first: AuditRow): Promise<string | null> {
  const [purge] = await sql<{ data: { last_deleted_hash?: string } }[]>`
    select data from app.audit_log where action = 'system.audit.purged' order by id desc limit 1`;
  const anchor = purge?.data?.last_deleted_hash;
  if (anchor && entryHash(anchor, rowToEntry(first)) === first.hash) return first.hash;
  return null;
}

/** Retention job: delete rows older than the limit, then log the purge itself. */
export async function purgeAuditLog(sql: Sql, retentionDays: number, now = new Date()): Promise<number> {
  return withTx(sql, async (tx) => {
    await tx`select pg_advisory_xact_lock(727001)`;
    const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
    const [range] = await tx<{ n: number; first: Date | null; last: Date | null; last_id: number | null }[]>`
      select count(*)::int as n, min(at) as first, max(at) as last, max(id) as last_id
      from app.audit_log where at < ${cutoff}`;
    if (!range || range.n === 0) return 0;
    const [lastDel] = await tx<{ hash: string }[]>`select hash from app.audit_log where id = ${range.last_id}`;
    await tx`select set_config('app.audit_purge', 'on', true)`;
    await tx`delete from app.audit_log where id <= ${range.last_id}`;
    await tx`select set_config('app.audit_purge', 'off', true)`;
    await writeAudit(tx, systemCtx(), {
      action: "system.audit.purged",
      data: {
        count: range.n,
        from: range.first?.toISOString() ?? null,
        until: range.last?.toISOString() ?? null,
        last_deleted_hash: lastDel?.hash ?? null,
      },
    });
    return range.n;
  });
}
