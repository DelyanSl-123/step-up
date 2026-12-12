import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { touchSession } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { getSession, SESSION_COOKIE } from "@/lib/request";

export const dynamic = "force-dynamic";

/** Remaining session time for the browser warning. Polling sends X-Background: 1 and doesn't extend it. */
export async function GET() {
  const s = await getSession();
  if (s.status !== "active") {
    return NextResponse.json({ active: false, reason: s.status === "expired" ? s.reason : "none" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ active: true, remainingMs: s.remainingMs }, { headers: { "Cache-Control": "no-store" } });
}

/** "Stay signed in" – an explicit activity touch. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const token = (await cookies()).get(SESSION_COOKIE().name)?.value;
  const ok = await touchSession(db(), token);
  if (!ok) return NextResponse.json({ active: false }, { status: 401 });
  const s = await getSession();
  return NextResponse.json({ active: true, remainingMs: s.status === "active" ? s.remainingMs : 0 }, { headers: { "Cache-Control": "no-store" } });
}
