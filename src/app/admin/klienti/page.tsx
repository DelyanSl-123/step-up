import { Suspense } from "react";
import { CustomersView } from "@/components/admin/views/People";

export const metadata = { title: "Клиенти" };

export default function Page() {
  return <Suspense><CustomersView /></Suspense>;
}
