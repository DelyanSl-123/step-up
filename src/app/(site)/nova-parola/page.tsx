import type { Metadata } from "next";
import { ResetView } from "@/components/forms/AuthPages";

export const metadata: Metadata = { title: "Нова парола", robots: { index: false }, referrer: "no-referrer" };

export default function ResetPage() {
  return <ResetView />;
}
