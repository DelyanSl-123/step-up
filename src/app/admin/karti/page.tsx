import { Suspense } from "react";
import { CardsView } from "@/components/admin/views/People";

export const metadata = { title: "Карти и цени" };

export default function Page() {
  return <Suspense><CardsView /></Suspense>;
}
