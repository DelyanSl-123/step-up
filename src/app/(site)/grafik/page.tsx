import type { Metadata } from "next";
import { Suspense } from "react";
import { ScheduleView } from "@/components/pages/ScheduleView";
import { catalogAtBuild } from "@/lib/build-data";

export const metadata: Metadata = {
  title: "График",
  description: "Седмичен график на класовете по танци, фитнес и йога. Виж свободните места и запази час онлайн.",
  alternates: { canonical: "/grafik/" },
};

export default async function SchedulePage() {
  return (
    <Suspense>
      <ScheduleView initial={await catalogAtBuild()} />
    </Suspense>
  );
}
