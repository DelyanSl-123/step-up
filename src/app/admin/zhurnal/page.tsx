import { Suspense } from "react";
import { AuditView } from "@/components/admin/views/Office";

export const metadata = { title: "Журнал на действията" };

export default function Page() {
  return <Suspense><AuditView /></Suspense>;
}
