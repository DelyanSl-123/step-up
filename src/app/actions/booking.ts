"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { flushEmailsLater } from "@/lib/after-response";
import { bookSession, cancelBooking } from "@/lib/booking/service";
import { requestMembership } from "@/lib/booking/memberships";
import { db } from "@/lib/db";
import { getCtx, getSession } from "@/lib/request";

export interface ActionState {
  ok: boolean;
  message: string;
  at?: number;
}

async function signedIn(next: string) {
  const s = await getSession();
  if (s.status === "expired") redirect(`/vhod?expired=1&next=${encodeURIComponent(next)}`);
  if (s.status !== "active") redirect(`/vhod?next=${encodeURIComponent(next)}`);
  return s;
}

function backTo(form: FormData, fallback: string): string {
  const v = form.get("back");
  return typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? v : fallback;
}

export async function bookAction(_prev: ActionState | null, form: FormData): Promise<ActionState> {
  const back = backTo(form, "/grafik");
  const s = await signedIn(back);
  const r = await bookSession(db(), await getCtx(), s.user.id, form.get("sessionId"));
  if (!r.ok) return { ok: false, message: r.message, at: Date.now() };
  flushEmailsLater();
  revalidatePath("/grafik");
  revalidatePath("/profil");
  revalidatePath("/");
  return {
    ok: true,
    message: r.status === "confirmed" ? "Мястото ви е запазено! Изпратихме ви имейл." : `Класът е пълен – вие сте №${r.position} в списъка на чакащи.`,
    at: Date.now(),
  };
}

export async function cancelBookingAction(_prev: ActionState | null, form: FormData): Promise<ActionState> {
  const s = await signedIn("/profil");
  const r = await cancelBooking(db(), await getCtx(), { userId: s.user.id, isAdmin: false }, form.get("bookingId"));
  if (!r.ok) return { ok: false, message: r.message, at: Date.now() };
  flushEmailsLater();
  revalidatePath("/profil");
  revalidatePath("/grafik");
  return {
    ok: true,
    message: r.refunded ? "Резервацията е отказана и посещението е върнато в картата ви." : r.late ? "Резервацията е отказана. Отказът е под 12 часа, затова посещението се отчита." : "Резервацията е отказана.",
    at: Date.now(),
  };
}

export async function requestMembershipAction(_prev: ActionState | null, form: FormData): Promise<ActionState> {
  const s = await signedIn("/tseni");
  const r = await requestMembership(db(), await getCtx(), s.user.id, form.get("planId"));
  if (!r.ok) return { ok: false, message: r.message, at: Date.now() };
  flushEmailsLater();
  revalidatePath("/profil/karti");
  return { ok: true, message: "Заявката е приета! Платете на рецепцията и ще активираме картата веднага.", at: Date.now() };
}
