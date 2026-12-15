import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth/session";
import { toSafeMessage } from "@/lib/errors";
import { can } from "@/lib/auth/permissions";
import { listLeadCandidates } from "@/lib/services/campaigns/campaigns";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await getSession();

  if (!session) {
    return NextResponse.json({ error: "Sign in to load leads." }, { status: 401 });
  }

  if (!can(session.user.role, "campaigns.assignLeads") && !can(session.user.role, "campaigns.create")) {
    return NextResponse.json({ error: "You cannot select campaign leads." }, { status: 403 });
  }

  try {
    const url = new URL(request.url);
    const result = await listLeadCandidates(session.user, {
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      sourceId: url.searchParams.get("sourceId") ?? undefined,
      priority: url.searchParams.get("priority") ?? undefined,
      city: url.searchParams.get("city") ?? undefined,
      tagId: url.searchParams.get("tagId") ?? undefined,
      page: Number(url.searchParams.get("page") ?? 1),
      pageSize: Number(url.searchParams.get("pageSize") ?? 20),
      excludeDnd: url.searchParams.get("excludeDnd") !== "false",
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: toSafeMessage(error, "Leads could not be loaded.") },
      { status: 500 },
    );
  }
}
