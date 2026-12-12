import { Suspense } from "react";
import { AuditRowView } from "@/components/admin/views/Office";

export const metadata = { title: "Запис от журнала" };

export default function Page() {
  return <Suspense><AuditRowView /></Suspense>;
}
