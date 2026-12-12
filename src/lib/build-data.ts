/**
 * Data read while the static site is built (GitHub Actions), so the HTML that search
 * engines see already has the classes, prices and events. The browser loads the
 * latest data again on every visit, so admin changes show at once.
 */
import { SUPABASE_KEY, SUPABASE_URL, assertPublicKey, isConfigured } from "./config";
import { EMPTY_CATALOG, type Catalog } from "./types";

let cached: Promise<Catalog> | null = null;

export function catalogAtBuild(): Promise<Catalog> {
  cached ??= load();
  return cached;
}

async function load(): Promise<Catalog> {
  if (!isConfigured) return EMPTY_CATALOG;
  assertPublicKey(SUPABASE_KEY);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/catalog`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`catalog ${res.status}`);
    return { ...EMPTY_CATALOG, ...((await res.json()) as Catalog) };
  } catch (e) {
    console.warn("[build] catalog not loaded, pages start empty:", e instanceof Error ? e.message : e);
    return EMPTY_CATALOG;
  }
}
