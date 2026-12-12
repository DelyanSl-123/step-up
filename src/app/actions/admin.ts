"use server";
import { revalidatePath } from "next/cache";
import { flushEmailsLater } from "@/lib/after-response";
import { deleteEntity, saveEntity, setImage, type Entity } from "@/lib/admin/entities";
import { adminEndSessions, setMessageHandled } from "@/lib/admin/queries";
import { verifyAuditChain, writeAudit } from "@/lib/audit";
import { activateMembership, cancelMembership, createActiveMembership } from "@/lib/booking/memberships";
import { bookSession, cancelBooking, cancelClassSession, createSessions, isUuid, setAttendance, updateSessionDetails } from "@/lib/booking/service";
import { db } from "@/lib/db";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, deleteFile, saveFile, sniffMedia } from "@/lib/storage";
import { getCtx, requireAdmin } from "@/lib/request";
import { formObject, type FormState } from "./types";

/**
 * Admin server actions. Every action checks the admin role (and 2FA) itself:
 * a server action is a public endpoint, so the page layout is not protection.
 */

async function admin(path: string) {
  const { user } = await requireAdmin(path);
  return { user, ctx: await getCtx() };
}

function str(form: FormData, k: string): string {
  const v = form.get(k);
  return typeof v === "string" ? v.trim() : "";
}
function num(form: FormData, k: string): number {
  return Number(str(form, k));
}
const done = (message: string): FormState => ({ ok: true, message, at: Date.now() });
const failed = (r: { message: string; field?: string }): FormState => ({ ok: false, message: r.message, field: r.field, at: Date.now() });

const PATHS: Record<Entity, string[]> = {
  rooms: ["/admin/zali", "/admin/grafik"],
  instructors: ["/admin/instruktori", "/"],
  class_types: ["/admin/klasove", "/grafik"],
  events: ["/admin/sabitiya", "/sabitiya", "/"],
  plans: ["/admin/karti", "/tseni"],
  gallery_items: ["/admin/galeriya", "/galeriya", "/"],
};
const ENTITIES = Object.keys(PATHS) as Entity[];

async function readUpload(form: FormData, field: string, allowVideo: boolean): Promise<{ ok: true; buf: Uint8Array; type: NonNullable<ReturnType<typeof sniffMedia>> } | { ok: false; message: string } | null> {
  const f = form.get(field);
  if (!(f instanceof File) || f.size === 0) return null;
  const max = allowVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (f.size > max) return { ok: false, message: `Файлът е твърде голям (до ${Math.round(max / 1_048_576)} MB).` };
  const buf = new Uint8Array(await f.arrayBuffer());
  // The content decides the type, never the file name or the browser's claim.
  const type = sniffMedia(buf);
  if (!type || (type.kind === "video" && !allowVideo)) {
    return { ok: false, message: allowVideo ? "Позволени са JPG, PNG, WebP, AVIF, MP4 и WebM." : "Позволени са JPG, PNG, WebP и AVIF." };
  }
  return { ok: true, buf, type };
}

export async function saveEntityAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const entity = str(form, "_entity") as Entity;
  if (!ENTITIES.includes(entity)) return failed({ message: "Непознат раздел." });
  const { ctx } = await admin(PATHS[entity][0]);
  const id = str(form, "_id") || null;
  const raw = formObject(form);
  for (const k of ["active", "published", "highlight"]) if (!form.has(k)) raw[k] = "false";

  const imageEntity = entity === "instructors" || entity === "class_types" || entity === "events" ? entity : null;
  const upload = imageEntity ? await readUpload(form, "image", false) : null;
  if (upload && !upload.ok) return failed({ message: upload.message, field: "image" });

  const r = await saveEntity(db(), ctx, entity, id, raw);
  if (!r.ok) return failed(r);
  if (imageEntity && upload?.ok) {
    const path = await saveFile(upload.buf, imageEntity === "instructors" ? "instructors" : "events", upload.type);
    const s = await setImage(db(), ctx, imageEntity, r.id, path);
    if (s.ok && s.old) await deleteFile(s.old);
  }
  PATHS[entity].forEach((p) => revalidatePath(p));
  return done(id ? "Промените са запазени." : "Добавено.");
}

export async function deleteEntityAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const entity = str(form, "_entity") as Entity;
  if (!ENTITIES.includes(entity)) return failed({ message: "Непознат раздел." });
  const { ctx } = await admin(PATHS[entity][0]);
  const r = await deleteEntity(db(), ctx, entity, str(form, "_id"));
  if (!r.ok) return failed(r);
  for (const k of ["photo_path", "image_path", "storage_path"]) {
    const p = r.row[k];
    if (typeof p === "string") await deleteFile(p);
  }
  PATHS[entity].forEach((p) => revalidatePath(p));
  return done("Изтрито.");
}

export async function uploadGalleryAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/galeriya");
  const upload = await readUpload(form, "file", true);
  if (!upload) return failed({ message: "Изберете снимка или видео.", field: "file" });
  if (!upload.ok) return failed({ message: upload.message, field: "file" });
  const width = num(form, "width");
  const height = num(form, "height");
  const path = await saveFile(upload.buf, "gallery", upload.type);
  const r = await saveEntity(db(), ctx, "gallery_items", null, formObject(form), {
    storage_path: path,
    kind: upload.type.kind,
    width: Number.isInteger(width) && width > 0 && width < 20000 ? width : null,
    height: Number.isInteger(height) && height > 0 && height < 20000 ? height : null,
  });
  if (!r.ok) {
    await deleteFile(path);
    return failed(r);
  }
  PATHS.gallery_items.forEach((p) => revalidatePath(p));
  return done("Качено.");
}

/* ---------------------------- schedule ---------------------------- */

export async function createSessionsAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/grafik");
  const kind = str(form, "what");
  const [type, id] = kind.split(":");
  const r = await createSessions(db(), ctx, {
    classTypeId: type === "class" && isUuid(id) ? id : undefined,
    eventId: type === "event" && isUuid(id) ? id : undefined,
    roomId: str(form, "roomId"),
    instructorId: str(form, "instructorId") || undefined,
    date: str(form, "date"),
    time: str(form, "time"),
    durationMin: num(form, "durationMin"),
    capacity: num(form, "capacity"),
    repeatWeeks: num(form, "repeatWeeks") || 1,
  });
  if (!r.ok) return failed(r);
  revalidatePath("/admin/grafik");
  revalidatePath("/grafik");
  return done(r.ids.length > 1 ? `Добавени ${r.ids.length} часа.` : "Часът е добавен.");
}

export async function updateSessionAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const id = str(form, "_id");
  const { ctx } = await admin(`/admin/grafik/${id}`);
  const r = await updateSessionDetails(db(), ctx, id, {
    capacity: num(form, "capacity"),
    instructorId: str(form, "instructorId") || null,
    roomId: str(form, "roomId"),
    date: str(form, "date"),
    time: str(form, "time"),
    durationMin: num(form, "durationMin"),
  });
  if (!r.ok) return failed(r);
  flushEmailsLater();
  revalidatePath(`/admin/grafik/${id}`);
  revalidatePath("/grafik");
  return done("Часът е обновен.");
}

export async function cancelSessionAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const id = str(form, "_id");
  const { ctx } = await admin(`/admin/grafik/${id}`);
  const r = await cancelClassSession(db(), ctx, id, str(form, "note").slice(0, 300) || null);
  if (!r.ok) return failed(r);
  flushEmailsLater();
  revalidatePath(`/admin/grafik/${id}`);
  revalidatePath("/grafik");
  return done(r.affected ? `Часът е отменен. Уведомихме ${r.affected} записани.` : "Часът е отменен.");
}

export async function attendanceAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/grafik");
  const status = str(form, "status");
  if (status !== "attended" && status !== "no_show" && status !== "confirmed") return failed({ message: "Невалиден статус." });
  const r = await setAttendance(db(), ctx, str(form, "bookingId"), status);
  if (!r.ok) return failed(r);
  revalidatePath(`/admin/grafik/${str(form, "sessionId")}`);
  return done(status === "attended" ? "Отбелязано: дошъл/а." : status === "no_show" ? "Отбелязано: не дойде." : "Върнато като записан/а.");
}

export async function adminCancelBookingAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { user, ctx } = await admin("/admin/rezervatsii");
  const r = await cancelBooking(db(), ctx, { userId: user.id, isAdmin: true }, str(form, "bookingId"));
  if (!r.ok) return failed(r);
  flushEmailsLater();
  revalidatePath("/admin", "layout");
  return done(r.refunded ? "Отказано. Посещението е върнато в картата." : "Резервацията е отказана.");
}

/** Book a customer by email (e.g. someone who called the studio). */
export async function adminBookAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const sessionId = str(form, "sessionId");
  const { ctx } = await admin(`/admin/grafik/${sessionId}`);
  const email = str(form, "email").toLowerCase();
  const [u] = await db()<{ id: string }[]>`select id from app.users where email = ${email} and deleted_at is null`;
  if (!u) return failed({ message: "Няма клиент с този имейл. Помолете го да се регистрира.", field: "email" });
  const r = await bookSession(db(), ctx, u.id, sessionId);
  if (!r.ok) return failed(r);
  flushEmailsLater();
  revalidatePath(`/admin/grafik/${sessionId}`);
  return done(r.status === "confirmed" ? "Клиентът е записан." : `Класът е пълен – клиентът е №${r.position} в чакащи.`);
}

/* ---------------------------- memberships ---------------------------- */

export async function activateMembershipAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/karti");
  const r = await activateMembership(db(), ctx, str(form, "id"), str(form, "startsOn") || undefined);
  if (!r.ok) return failed(r);
  flushEmailsLater();
  revalidatePath("/admin", "layout");
  return done("Картата е активирана.");
}

export async function cancelMembershipAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/karti");
  const r = await cancelMembership(db(), ctx, str(form, "id"));
  if (!r.ok) return failed(r);
  revalidatePath("/admin", "layout");
  return done("Картата е анулирана.");
}

export async function sellMembershipAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/karti");
  let userId = str(form, "userId");
  if (!userId) {
    const email = str(form, "email").toLowerCase();
    const [u] = await db()<{ id: string }[]>`select id from app.users where email = ${email} and deleted_at is null`;
    if (!u) return failed({ message: "Няма клиент с този имейл. Помолете го да се регистрира.", field: "email" });
    userId = u.id;
  }
  const r = await createActiveMembership(db(), ctx, userId, str(form, "planId"), str(form, "startsOn") || undefined);
  if (!r.ok) return failed(r);
  flushEmailsLater();
  revalidatePath("/admin", "layout");
  return done("Картата е продадена и активна.");
}

/* ---------------------------- customers, messages, log ---------------------------- */

export async function endCustomerSessionsAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/klienti");
  const r = await adminEndSessions(db(), ctx, str(form, "userId"));
  if (!r.ok) return failed(r);
  revalidatePath(`/admin/klienti/${str(form, "userId")}`);
  return done(r.count ? `Отписани устройства: ${r.count}.` : "Няма активни устройства.");
}

export async function messageHandledAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const { ctx } = await admin("/admin/saobshteniya");
  const handled = str(form, "handled") === "1";
  const r = await setMessageHandled(db(), ctx, str(form, "id"), handled);
  if (!r.ok) return failed(r);
  revalidatePath("/admin", "layout");
  return done(handled ? "Отбелязано като обработено." : "Върнато в нови.");
}

export async function verifyAuditAction(_prev: FormState | null): Promise<FormState> {
  const { ctx } = await admin("/admin/zhurnal");
  const r = await verifyAuditChain(db());
  await writeAudit(db(), ctx, { action: "admin.audit.verified", result: r.ok ? "success" : "failure", data: { checked: r.checked, broken_id: r.brokenId } });
  return r.ok
    ? done(`Журналът е цял: проверени ${r.checked} записа, няма променени или изтрити.`)
    : { ok: false, message: `Внимание: запис №${r.brokenId} е променен или пред него липсва запис. Проверени до този момент: ${r.checked}.`, at: Date.now() };
}
