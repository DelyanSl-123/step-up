"use client";
import { ENTITIES, parseEntity, type Entity } from "@/lib/admin/entities";
import { removeMedia, uploadMedia } from "@/lib/admin/media";
import { rpc } from "@/lib/supabase";
import type { FormState } from "@/lib/types";
import { attempt, fail, notifyChanged, ok, str } from "./util";

/**
 * Admin actions in the browser. They only call database functions: each one checks
 * the admin role and the 2FA level itself (app.require_admin), so hiding a button
 * is never the protection.
 */

type Action = (prev: FormState | null, form: FormData) => Promise<FormState>;

const num = (form: FormData, k: string) => Number(str(form, k));
const orNull = (v: string) => v || null;

function formObject(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

const IMAGE: Partial<Record<Entity, { column: "photo_path" | "image_path"; folder: "instructors" | "events" }>> = {
  instructors: { column: "photo_path", folder: "instructors" },
  class_types: { column: "image_path", folder: "events" },
  events: { column: "image_path", folder: "events" },
};

/** Changes always reload the lists on the page. */
function done(message: string): FormState {
  notifyChanged();
  return ok(message);
}

export const saveEntityAction: Action = async (_prev, form) => {
  const entity = str(form, "_entity") as Entity;
  if (!ENTITIES.includes(entity)) return fail("Непознат раздел.");
  const id = str(form, "_id") || null;
  const raw = formObject(form);
  for (const k of ["active", "published", "highlight"]) if (!form.has(k)) raw[k] = "false";
  const parsed = parseEntity(entity, raw, !id);
  if (!parsed.ok) return fail(parsed.message, parsed.field);
  const data = parsed.data;
  return attempt(async () => {
    const img = IMAGE[entity];
    const file = form.get("image");
    const up = img ? await uploadMedia(file instanceof File ? file : null, img.folder, false) : null;
    if (up && !up.ok) return fail(up.message, "image");
    if (img && up?.ok) data[img.column] = up.path;
    const old = img && up?.ok ? str(form, "_old_image") : "";
    try {
      await rpc("admin_save", { p_entity: entity, p_id: id, p_data: data });
    } catch (e) {
      if (up?.ok) await removeMedia([up.path]);
      throw e;
    }
    if (old) await removeMedia([old]);
    return done(id ? "Промените са запазени." : "Добавено.");
  });
};

export const deleteEntityAction: Action = async (_prev, form) => {
  const entity = str(form, "_entity") as Entity;
  if (!ENTITIES.includes(entity)) return fail("Непознат раздел.");
  return attempt(async () => {
    const files = await rpc<string[] | null>("admin_delete", { p_entity: entity, p_id: str(form, "_id") });
    await removeMedia(files ?? []);
    return done("Изтрито.");
  });
};

export const uploadGalleryAction: Action = async (_prev, form) => {
  const file = form.get("file");
  const parsed = parseEntity("gallery_items", { ...formObject(form), published: form.has("published") ? "on" : "false" }, true);
  if (!parsed.ok) return fail(parsed.message, parsed.field);
  return attempt(async () => {
    const up = await uploadMedia(file instanceof File ? file : null, "gallery", true);
    if (!up) return fail("Изберете снимка или видео.", "file");
    if (!up.ok) return fail(up.message, "file");
    const width = num(form, "width");
    const height = num(form, "height");
    const ok = (n: number) => Number.isInteger(n) && n > 0 && n < 20000;
    try {
      await rpc("admin_save", {
        p_entity: "gallery_items",
        p_id: null,
        p_data: { ...parsed.data, storage_path: up.path, kind: up.type.kind, width: ok(width) ? width : null, height: ok(height) ? height : null },
      });
    } catch (e) {
      await removeMedia([up.path]);
      throw e;
    }
    return done("Качено.");
  }, "file");
};

/* ---------------------------- schedule ---------------------------- */

export const createSessionsAction: Action = async (_prev, form) =>
  attempt(async () => {
    const [type, id] = str(form, "what").split(":");
    const ids = await rpc<string[]>("admin_create_sessions", {
      p_class_type: type === "class" ? id : null,
      p_event: type === "event" ? id : null,
      p_room: orNull(str(form, "roomId")),
      p_instructor: orNull(str(form, "instructorId")),
      p_date: orNull(str(form, "date")),
      p_time: orNull(str(form, "time")),
      p_duration: num(form, "durationMin") || null,
      p_capacity: num(form, "capacity") || null,
      p_weeks: num(form, "repeatWeeks") || 1,
    });
    return done(ids.length > 1 ? `Добавени ${ids.length} часа.` : "Часът е добавен.");
  });

export const updateSessionAction: Action = async (_prev, form) =>
  attempt(async () => {
    await rpc("admin_update_session", {
      p_id: str(form, "_id"),
      p_capacity: num(form, "capacity") || null,
      p_instructor: orNull(str(form, "instructorId")),
      p_room: orNull(str(form, "roomId")),
      p_date: orNull(str(form, "date")),
      p_time: orNull(str(form, "time")),
      p_duration: num(form, "durationMin") || null,
    });
    return done("Часът е обновен.");
  });

export const cancelSessionAction: Action = async (_prev, form) =>
  attempt(async () => {
    const n = await rpc<number>("admin_cancel_session", { p_id: str(form, "_id"), p_note: str(form, "note").slice(0, 300) || null });
    return done(n ? `Часът е отменен. Уведомихме ${n} записани.` : "Часът е отменен.");
  });

export const attendanceAction: Action = async (_prev, form) =>
  attempt(async () => {
    const status = str(form, "status");
    await rpc("admin_set_attendance", { p_booking: str(form, "bookingId"), p_status: status });
    return done(status === "attended" ? "Отбелязано: дошъл/а." : status === "no_show" ? "Отбелязано: не дойде." : "Върнато като записан/а.");
  });

export const adminCancelBookingAction: Action = async (_prev, form) =>
  attempt(async () => {
    const r = await rpc<{ refunded?: boolean } | null>("cancel_booking", { p_booking: str(form, "bookingId") });
    return done(r?.refunded ? "Отказано. Посещението е върнато в картата." : "Резервацията е отказана.");
  });

export const adminBookAction: Action = async (_prev, form) =>
  attempt(async () => {
    const r = await rpc<{ status: string; position?: number | null }>("admin_book", { p_session: str(form, "sessionId"), p_email: str(form, "email") });
    return done(r.status === "confirmed" ? "Клиентът е записан." : `Класът е пълен – клиентът е №${r.position ?? "?"} в чакащи.`);
  }, "email");

/* ---------------------------- memberships ---------------------------- */

export const activateMembershipAction: Action = async (_prev, form) =>
  attempt(async () => {
    await rpc("admin_activate_membership", { p_id: str(form, "id"), p_starts: orNull(str(form, "startsOn")) });
    return done("Картата е активирана.");
  });

export const cancelMembershipAction: Action = async (_prev, form) =>
  attempt(async () => {
    await rpc("admin_cancel_membership", { p_id: str(form, "id") });
    return done("Картата е анулирана.");
  });

export const sellMembershipAction: Action = async (_prev, form) =>
  attempt(async () => {
    await rpc("admin_sell_membership", { p_email: str(form, "email"), p_plan: orNull(str(form, "planId")), p_starts: orNull(str(form, "startsOn")) });
    return done("Картата е продадена и активна.");
  }, "email");

/* ---------------------------- customers, messages, log ---------------------------- */

export const endCustomerSessionsAction: Action = async (_prev, form) =>
  attempt(async () => {
    const n = await rpc<number>("admin_end_customer_sessions", { p_id: str(form, "userId") });
    return done(n ? `Отписани устройства: ${n}.` : "Няма активни устройства.");
  });

export const setRoleAction: Action = async (_prev, form) => {
  const role = str(form, "role");
  if (role !== "admin" && role !== "customer") return fail("Невалидна роля.");
  const password = str(form, "password");
  if (!password) return fail("Въведете паролата си.", "password");
  return attempt(async () => {
    const okPw = await rpc<boolean>("admin_set_role", { p_user: str(form, "userId"), p_role: role, p_password: password });
    if (!okPw) return fail("Грешна парола.", "password");
    return done(role === "admin" ? "Профилът вече е администратор." : "Админ правата са премахнати.");
  }, "password");
};

export const messageHandledAction: Action = async (_prev, form) =>
  attempt(async () => {
    const handled = str(form, "handled") === "1";
    await rpc("admin_message_handled", { p_id: str(form, "id"), p_handled: handled });
    return done(handled ? "Отбелязано като обработено." : "Върнато в нови.");
  });

export const verifyAuditAction: Action = async () =>
  attempt(async () => {
    const r = await rpc<{ ok: boolean; checked: number; broken_id: number | null }>("admin_audit_verify");
    notifyChanged();
    return r.ok
      ? ok(`Журналът е цял: проверени ${r.checked} записа, няма променени или изтрити.`)
      : fail(`Внимание: запис №${r.broken_id} е променен или пред него липсва запис. Проверени до този момент: ${r.checked}.`);
  });
