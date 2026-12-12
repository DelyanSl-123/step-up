import type { Metadata } from "next";
import { EventsView } from "@/components/pages/EventsView";
import { catalogAtBuild } from "@/lib/build-data";

export const metadata: Metadata = {
  title: "Събития и уъркшопи",
  description: "Уъркшопи с гост-хореографи, партита и шоута в Step Up with Plamy. Запази място онлайн.",
  alternates: { canonical: "/sabitiya/" },
};

export default async function EventsPage() {
  return <EventsView initial={await catalogAtBuild()} />;
}
