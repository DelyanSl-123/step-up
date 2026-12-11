import { NextResponse, type NextRequest } from "next/server";
import { ALL_AI_GROUPS, matchAiBot, type AiBotGroup } from "@/lib/security/core";
import { buildCsp, STATIC_SECURITY_HEADERS } from "@/lib/security/headers";

const blockedCounts = new Map<string, number>();

function aiGroups(): AiBotGroup[] {
  const raw = process.env.AI_BOT_BLOCK;
  if (raw === undefined) return ALL_AI_GROUPS;
  return raw.split(",").map((g) => g.trim()).filter((g): g is AiBotGroup => (ALL_AI_GROUPS as string[]).includes(g));
}

/**
 * Runs before every route, static file and API:
 * 1. AI crawlers and chatbot fetchers get 403 (robots.txt stays readable for them).
 * 2. Every request gets an id, used in audit records and error messages.
 * 3. HTML gets a per-request CSP nonce and security headers.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId = crypto.randomUUID();

  if (pathname !== "/robots.txt") {
    const bot = matchAiBot(request.headers.get("user-agent") ?? undefined, aiGroups());
    if (bot) {
      const n = (blockedCounts.get(bot) ?? 0) + 1;
      blockedCounts.set(bot, n);
      console.info(JSON.stringify({ level: "info", msg: "ai bot blocked", bot, count: n, path: pathname.slice(0, 100) }));
      return new NextResponse("Access for AI crawlers and assistants is not permitted on this site.\n", {
        status: 403,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Vary: "User-Agent", "X-Request-Id": requestId },
      });
    }
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const https = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const csp = buildCsp(nonce, process.env.NODE_ENV === "development", https);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Request-Id", requestId);
  response.headers.set("Vary", "User-Agent");
  response.headers.set("X-Robots-Tag", "noai, noimageai");
  for (const [k, v] of Object.entries(STATIC_SECURITY_HEADERS)) response.headers.set(k, v);
  if (https) {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except Next's prefetch requests; static files are included so bots are blocked there too.
    { source: "/((?!_next/image).*)", missing: [{ type: "header", key: "next-router-prefetch" }] },
  ],
};
