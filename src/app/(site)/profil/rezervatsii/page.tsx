import type { Metadata } from "next";
import { AccountBookings } from "@/components/account/AccountBookings";

export const metadata: Metadata = { title: "Резервации", robots: { index: false } };

export default function Page() {
  return <AccountBookings />;
}
