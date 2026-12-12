import { Suspense } from "react";
import { EventsView } from "@/components/admin/views/Catalog";

export const metadata = { title: "Събития" };

export default function Page() {
  return <Suspense><EventsView /></Suspense>;
}
