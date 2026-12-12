import { Suspense } from "react";
import { ReportsView } from "@/components/admin/views/Office";

export const metadata = { title: "Отчети" };

export default function Page() {
  return <Suspense><ReportsView /></Suspense>;
}
