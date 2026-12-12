"use client";
import { rpc } from "@/lib/supabase";
import type { FormState } from "@/lib/types";
import { attempt, fail, notifyChanged, ok, str } from "./util";

export async function bookAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  return attempt(async () => {
    const r = await rpc<{ status: "confirmed" | "waitlisted"; position?: number }>("book", { p_session: str(form, "sessionId") });
    notifyChanged();
    return ok(r.status === "confirmed" ? "Мястото ви е запазено! Изпратихме ви имейл." : `Класът е пълен – вие сте №${r.position} в списъка на чакащи.`);
  });
}

export async function cancelBookingAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  return attempt(async () => {
    const r = await rpc<{ refunded: boolean; late: boolean }>("cancel_booking", { p_booking: str(form, "bookingId") });
    notifyChanged();
    return ok(
      r.refunded
        ? "Резервацията е отказана и посещението е върнато в картата ви."
        : r.late
          ? "Резервацията е отказана. Отказът е под 12 часа, затова посещението се отчита."
          : "Резервацията е отказана.",
    );
  });
}

export async function requestMembershipAction(_prev: FormState | null, form: FormData): Promise<FormState> {
  const planId = str(form, "planId");
  if (!planId) return fail("Изберете карта.");
  return attempt(async () => {
    await rpc("request_membership", { p_plan: planId });
    notifyChanged();
    return ok("Заявката е приета! Платете на рецепцията и ще активираме картата веднага.");
  });
}
