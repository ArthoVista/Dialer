import { getSession } from "@/lib/auth/session";
import { checkRateLimit, recordRateHit } from "@/lib/auth/rate-limit";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { toSafeMessage } from "@/lib/errors";
import {
  isValidPreset,
  resolveDateRange,
} from "@/lib/reports/date-range";
import { exportReportCsv } from "@/lib/services/reports/exports";

export const runtime = "nodejs";

const TYPES = ["calls", "followups", "leads", "campaigns", "agents"] as const;

/**
 * CSV download. Same scope/permission checks as the on-screen report:
 * `reports.export` plus the role's report scope inside every export
 * service. Capped at 10,000 rows server-side.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return new Response("Sign in to download this report.", { status: 401 });
  }

  const rate = checkRateLimit("export", session.user.id);
  recordRateHit("export", session.user.id);
  if (rate.blocked) {
    return new Response("Too many downloads. Wait a while and try again.", {
      status: 429,
      headers: { "Retry-After": String(rate.retryAfterSeconds) },
    });
  }

  const url = new URL(request.url);
  const type = url.searchParams.get("type") ?? "";
  const presetParam = url.searchParams.get("preset") ?? "LAST_30";
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");

  if (!(TYPES as readonly string[]).includes(type)) {
    return new Response("Unknown report type.", { status: 400 });
  }
  if (!isValidPreset(presetParam)) {
    return new Response("Unknown date range.", { status: 400 });
  }

  const range = resolveDateRange(presetParam, from, to);
  if (!range) {
    return new Response("Invalid custom date range.", { status: 400 });
  }

  try {
    const meta = await getRequestMeta();
    const { fileName, csv } = await exportReportCsv(session.user, type, range, undefined, meta.ipAddress);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return new Response(
      toSafeMessage(error, "The report could not be downloaded."),
      { status: 400 },
    );
  }
}
