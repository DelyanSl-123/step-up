import type { Metadata } from "next";
import { AccountData } from "@/components/account/AccountData";

export const metadata: Metadata = { title: "Лични данни", robots: { index: false } };

export default function Page() {
  return <AccountData />;
}
