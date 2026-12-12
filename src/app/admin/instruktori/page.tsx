import { Suspense } from "react";
import { InstructorsView } from "@/components/admin/views/Catalog";

export const metadata = { title: "Инструктори" };

export default function Page() {
  return <Suspense><InstructorsView /></Suspense>;
}
