import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth/session";
import { checkRateLimit, recordRateHit } from "@/lib/auth/rate-limit";
import { toSafeMessage } from "@/lib/errors";
import { createLeadImport } from "@/lib/services/leads/imports";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getSession();

  if (!session) {
    return NextResponse.json({ error: "Sign in to import leads." }, { status: 401 });
  }

  const rate = checkRateLimit("import", session.user.id);
  recordRateHit("import", session.user.id);
  if (rate.blocked) {
    return NextResponse.json(
      { error: "Too many imports. Wait a while and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Choose a CSV or XLSX file." }, { status: 400 });
    }

    const result = await createLeadImport(session.user, {
      fileName: file.name,
      mimeType: file.type,
      buffer: Buffer.from(await file.arrayBuffer()),
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: toSafeMessage(error, "The file could not be read.") },
      { status: error instanceof Error && error.name === "AppError" ? 400 : 500 },
    );
  }
}
