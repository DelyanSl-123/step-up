import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginView } from "@/components/forms/AuthPages";

export const metadata: Metadata = { title: "Вход", robots: { index: false } };

export default function LoginPage() {
  return <Suspense><LoginView /></Suspense>;
}
