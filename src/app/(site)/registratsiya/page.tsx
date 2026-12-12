import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterView } from "@/components/forms/AuthPages";

export const metadata: Metadata = { title: "Регистрация", robots: { index: false } };

export default function RegisterPage() {
  return <Suspense><RegisterView /></Suspense>;
}
