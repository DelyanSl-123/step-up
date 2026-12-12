export const dynamic = "force-dynamic";

import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = env().siteUrl;
  const pages: [string, number, MetadataRoute.Sitemap[number]["changeFrequency"]][] = [
    ["", 1, "weekly"],
    ["/grafik", 0.9, "daily"],
    ["/sabitiya", 0.8, "weekly"],
    ["/tseni", 0.8, "monthly"],
    ["/galeriya", 0.6, "weekly"],
    ["/kontakti", 0.7, "yearly"],
    ["/poveritelnost", 0.2, "yearly"],
    ["/obshti-usloviya", 0.2, "yearly"],
  ];
  return pages.map(([p, priority, changeFrequency]) => ({ url: `${base}${p}`, priority, changeFrequency }));
}
