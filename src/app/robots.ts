export const dynamic = "force-dynamic";

import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { aiBotTokens } from "@/lib/security/core";

/** Search engines welcome (except private areas); AI crawlers excluded per AI_BOT_BLOCK. */
export default function robots(): MetadataRoute.Robots {
  const c = env();
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/admin", "/profil", "/api/", "/vhod", "/registratsiya", "/nova-parola", "/zabravena-parola"] },
      ...aiBotTokens(c.aiBotBlock).map((t) => ({ userAgent: t, disallow: "/" })),
    ],
    sitemap: `${c.siteUrl}/sitemap.xml`,
  };
}
