import { NextResponse, type NextRequest } from "next/server";
import { exportAuditCsv } from "@/lib/admin/queries";
import { db } from "@/lib/db";
import { getCtx, getSession } from "@/lib/request";

export const dynamic = "force-dynamic";

/** CSV export of the filtered audit log. Admin + 2FA only; the export is itself logged. */
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (s.status !== "active") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (s.user.role !== "admin" || !s.user.totp_enabled_at) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const q = req.nextUrl.searchParams;
  const get = (k: string) => q.get(k) ?? undefined;
  const csv = await exportAuditCsv(db(), await getCtx(), { from: get("ot"), to: get("do"), actor: get("actor"), action: get("action"), result: get("result"), target: get("target") });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="zhurnal-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
