import type { Metadata } from "next";
import { PricingView } from "@/components/pages/PricingView";
import { catalogAtBuild } from "@/lib/build-data";

export const metadata: Metadata = {
  title: "Цени и карти",
  description: "Единично посещение, карти за 8 и 12 посещения и неограничен месец. Първият клас е безплатен.",
  alternates: { canonical: "/tseni/" },
};

export default async function PricingPage() {
  return <PricingView initial={await catalogAtBuild()} />;
}
