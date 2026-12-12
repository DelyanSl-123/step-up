import type { Metadata } from "next";
import { AccountCards } from "@/components/account/AccountCards";

export const metadata: Metadata = { title: "Карти", robots: { index: false } };

export default function Page() {
  return <AccountCards />;
}
