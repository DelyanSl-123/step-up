"use client";
import { useAuth } from "./auth";
import { useRpc } from "./live";
import { useNow } from "./now";
import type { MembershipView, MyBooking } from "./types";

/** My bookings split into upcoming (soonest first) and history. */
export function useMyBookings() {
  const { session } = useAuth();
  const r = useRpc<MyBooking[]>(session ? "my_bookings" : null, {}, `b|${session?.user.id}`);
  const now = useNow();
  const live = (b: MyBooking) => ["confirmed", "waitlisted"].includes(b.status) && new Date(b.ends_at).getTime() > now;
  const all = r.data;
  return {
    ...r,
    upcoming: all ? all.filter(live).reverse() : null,
    history: all ? all.filter((b) => !live(b)) : null,
  };
}

export function useMyMemberships() {
  const { session } = useAuth();
  return useRpc<MembershipView[]>(session ? "my_memberships" : null, {}, `m|${session?.user.id}`);
}
