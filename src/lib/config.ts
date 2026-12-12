/**
 * Public settings baked into the static build (NEXT_PUBLIC_*). Nothing here is secret:
 * the publishable key is meant to be in the browser; Row Level Security and the
 * database functions decide what it can do.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
/** Cloudflare Turnstile site key (public). Empty = no CAPTCHA widget (Supabase must then not require one). */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
export const MEDIA_BUCKET = "media";

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

/** Refuses a secret key in the public build (sb_secret_… or a service_role JWT). */
export function assertPublicKey(key: string): void {
  if (key.startsWith("sb_secret_")) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is a SECRET key. Use the publishable key.");
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { role?: string };
      if (payload.role && payload.role !== "anon") throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not the anon/publishable key.");
    } catch (e) {
      if (e instanceof Error && e.message.includes("PUBLISHABLE")) throw e;
    }
  }
}

/** A path inside the site, with the GitHub Pages sub-path in front (for plain <a>, <img> and redirects). */
export function sitePath(path: string): string {
  return `${BASE_PATH}${path}`;
}

/** Public URL of a file in the media bucket (or an absolute URL as is). */
export function mediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https:\/\//.test(path)) return path;
  if (!SUPABASE_URL) return null;
  return `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
