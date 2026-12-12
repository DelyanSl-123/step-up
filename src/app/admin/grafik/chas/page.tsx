import { Suspense } from "react";
import { SessionView } from "@/components/admin/views/Schedule";

export const metadata = { title: "Час" };

export default function Page() {
  return <Suspense><SessionView /></Suspense>;
}
