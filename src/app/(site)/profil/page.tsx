import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountHome } from "@/components/account/AccountHome";

export const metadata: Metadata = { title: "Моят профил", robots: { index: false } };

export default function Page() {
  return <Suspense><AccountHome /></Suspense>;
}
