import type { Metadata } from "next";
import { Suspense } from "react";
import { GalleryView } from "@/components/pages/GalleryView";
import { catalogAtBuild } from "@/lib/build-data";

export const metadata: Metadata = {
  title: "Галерия",
  description: "Снимки и видео от класовете, събитията и шоутата в Step Up with Plamy.",
  alternates: { canonical: "/galeriya/" },
};

export default async function GalleryPage() {
  return (
    <Suspense>
      <GalleryView initial={await catalogAtBuild()} />
    </Suspense>
  );
}
