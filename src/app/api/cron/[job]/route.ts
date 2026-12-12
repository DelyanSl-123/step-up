import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { cronAuthorized, runJob, type Job } from "@/lib/maintenance";

export const dynamic = "force-dynamic";

const JOBS: Job[] = ["frequent", "daily"];

/** Scheduled jobs: POST /api/cron/frequent and /api/cron/daily with "Authorization: Bearer $CRON_SECRET". */
export async function POST(req: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const { job } = await params;
  if (!JOBS.includes(job as Job)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!cronAuthorized(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const result = await runJob(db(), job as Job);
    return NextResponse.json({ ok: true, job, ...result });
  } catch (e) {
    console.error(JSON.stringify({ level: "error", msg: "cron job failed", job, error: String(e) }));
    return NextResponse.json({ error: "job_failed" }, { status: 500 });
  }
}
