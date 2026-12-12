"use client";
import { MEDIA_BUCKET } from "@/lib/config";
import { supabase } from "@/lib/supabase";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 5.5 * 1024 * 1024;

export type MediaType = { ext: string; mime: string; kind: "image" | "video" };
export type Folder = "gallery" | "instructors" | "events";

/** The real type from the first bytes; the file name and the browser's guess are not trusted. */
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

function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (x) => x.toString(16).padStart(2, "0")).join("");
}

export type Upload = { ok: true; path: string; type: MediaType } | { ok: false; message: string };

/**
 * Checks a chosen file and uploads it to the media bucket (admins only, by the bucket's
 * policies). Returns null when no file was chosen.
 */
export async function uploadMedia(file: File | null, folder: Folder, allowVideo: boolean): Promise<Upload | null> {
  if (!file || file.size === 0) return null;
  const max = allowVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > max) return { ok: false, message: `Файлът е твърде голям (до ${String(Math.round((max / 1_048_576) * 10) / 10).replace(".", ",")} MB).` };
  const buf = new Uint8Array(await file.arrayBuffer());
  const type = sniffMedia(buf);
  if (!type || (type.kind === "video" && !allowVideo)) {
    return { ok: false, message: allowVideo ? "Позволени са JPG, PNG, WebP, AVIF и MP4." : "Позволени са JPG, PNG, WebP и AVIF." };
  }
  const path = `${folder}/${new Date().toISOString().slice(0, 7)}/${randomHex(12)}.${type.ext}`;
  const { error } = await supabase().storage.from(MEDIA_BUCKET).upload(path, buf, { contentType: type.mime, cacheControl: "31536000", upsert: false });
  if (error) return { ok: false, message: "Качването не успя. Опитайте отново." };
  return { ok: true, path, type };
}

/** Removes files we created (best effort: a left-over file is harmless). */
export async function removeMedia(paths: (string | null | undefined)[]): Promise<void> {
  const ours = paths.filter((p): p is string => typeof p === "string" && /^(gallery|instructors|events)\/\d{4}-\d{2}\/[a-f0-9]{24}\.[a-z0-9]+$/.test(p));
  if (ours.length) await supabase().storage.from(MEDIA_BUCKET).remove(ours).then(() => undefined, () => undefined);
}
