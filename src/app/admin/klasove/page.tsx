import { Suspense } from "react";
import { ClassTypesView } from "@/components/admin/views/Catalog";

export const metadata = { title: "Класове" };

export default function Page() {
  return <Suspense><ClassTypesView /></Suspense>;
}
