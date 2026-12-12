import type { Metadata } from "next";
import { ForgotView } from "@/components/forms/AuthPages";

export const metadata: Metadata = { title: "Забравена парола", robots: { index: false } };

export default function ForgotPage() {
  return <ForgotView />;
}
