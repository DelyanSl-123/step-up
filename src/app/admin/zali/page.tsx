import { Suspense } from "react";
import { RoomsView } from "@/components/admin/views/Catalog";

export const metadata = { title: "Зали" };

export default function Page() {
  return <Suspense><RoomsView /></Suspense>;
}
