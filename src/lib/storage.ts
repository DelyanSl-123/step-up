/**
 * File storage for gallery photos, instructor portraits and event images.
 * Production: Supabase Storage (public bucket). Development/tests: public/uploads.
 */
import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 5.5 * 1024 * 1024;

export type MediaType = { ext: string; mime: string; kind: "image" | "video" };

/** Detect the real type from the first bytes; the browser's Content-Type and filename are not trusted. */
export function sniffMedia(buf: Uint8Array): MediaType | null {
  const b = (i: number) => buf[i];
  const ascii = (from: number, to: number) => String.fromCharCode(...buf.slice(from, to));
  if (buf.length < 12) return null;
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return { ext: "jpg", mime: "image/jpeg", kind: "image" };
  if (b(0) === 0x89 && ascii(1, 4) === "PNG") return { ext: "png", mime: "image/png", kind: "image" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", mime: "image/webp", kind: "image" };
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "avif" || brand === "avis") return { ext: "avif", mime: "image/avif", kind: "image" };
    if (["isom", "iso2", "mp41", "mp42", "avc1", "M4V "].includes(brand)) return { ext: "mp4", mime: "video/mp4", kind: "video" };
  }
  return null;
}

export function publicUrl(storagePath: string): string {
  const c = env();
  if (/^https:\/\//.test(storagePath)) return storagePath;
  if (c.storageDriver === "supabase") return `${c.supabaseUrl}/storage/v1/object/public/${c.storageBucket}/${storagePath}`;
  return `/uploads/${storagePath}`;
}

export async function saveFile(buf: Uint8Array, folder: "gallery" | "instructors" | "events", type: MediaType): Promise<string> {
  const c = env();
  const name = `${folder}/${new Date().toISOString().slice(0, 7)}/${randomBytes(12).toString("hex")}.${type.ext}`;
  if (c.storageDriver === "supabase") {
    const res = await fetch(`${c.supabaseUrl}/storage/v1/object/${c.storageBucket}/${name}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.supabaseServiceKey}`, "Content-Type": type.mime, "x-upsert": "false", "Cache-Control": "max-age=31536000" },
      body: Buffer.from(buf),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`storage upload failed: ${res.status}`);
    return name;
  }
  const full = path.join(process.cwd(), "public", "uploads", name);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buf);
  return name;
}

export async function deleteFile(storagePath: string): Promise<void> {
  if (!/^[a-z]+\/\d{4}-\d{2}\/[a-f0-9]{24}\.[a-z0-9]+$/.test(storagePath)) return; // only files we created
  const c = env();
  if (c.storageDriver === "supabase") {
    await fetch(`${c.supabaseUrl}/storage/v1/object/${c.storageBucket}/${storagePath}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${c.supabaseServiceKey}` },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
    return;
  }
  await unlink(path.join(process.cwd(), "public", "uploads", storagePath)).catch(() => undefined);
}
