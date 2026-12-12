import type { MetadataRoute } from "next";
import { aiBotTokens } from "@/lib/ai-bots";
import { BASE_PATH, SITE_URL } from "@/lib/config";

export const dynamic = "force-static";

/** Search engines welcome (except private areas); AI crawlers asked to stay away. */
export default function robots(): MetadataRoute.Robots {
  const p = (s: string) => `${BASE_PATH}${s}`;
  return {
    rules: [
      { userAgent: "*", allow: p("/"), disallow: ["/admin/", "/profil/", "/vhod/", "/registratsiya/", "/nova-parola/", "/zabravena-parola/"].map(p) },
      ...aiBotTokens().map((t) => ({ userAgent: t, disallow: "/" })),
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
