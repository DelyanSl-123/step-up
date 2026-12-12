import { Suspense } from "react";
import { ScheduleView } from "@/components/admin/views/Schedule";

export const metadata = { title: "График" };

export default function Page() {
  return <Suspense><ScheduleView /></Suspense>;
}
