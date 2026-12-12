import { Suspense } from "react";
import { BookingsView } from "@/components/admin/views/People";

export const metadata = { title: "Резервации" };

export default function Page() {
  return <Suspense><BookingsView /></Suspense>;
}
