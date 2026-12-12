import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { logout } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { getCtx, SESSION_COOKIE } from "@/lib/request";

/** Plain-form sign-out (works without JavaScript). Same-origin only. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const jar = await cookies();
  const c = SESSION_COOKIE();
  await logout(db(), await getCtx(), jar.get(c.name)?.value);
  const res = NextResponse.redirect(new URL("/vhod?msg=logout", req.url), 303);
  res.cookies.set(c.name, "", { ...c.options, maxAge: 0 });
  return res;
}
