import { Suspense } from "react";
import { CustomerView } from "@/components/admin/views/People";

export const metadata = { title: "Клиент" };

export default function Page() {
  return <Suspense><CustomerView /></Suspense>;
}
