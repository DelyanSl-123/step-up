import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountSecurity } from "@/components/account/AccountSecurity";

export const metadata: Metadata = { title: "Сигурност", robots: { index: false } };

export default function SecurityPage() {
  return <Suspense><AccountSecurity /></Suspense>;
}
