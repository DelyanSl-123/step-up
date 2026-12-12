import type { Metadata } from "next";
import { Suspense } from "react";
import { CodeView } from "@/components/forms/AuthPages";

export const metadata: Metadata = { title: "Код за вход", robots: { index: false } };

export default function TwoFactorPage() {
  return <Suspense><CodeView /></Suspense>;
}
