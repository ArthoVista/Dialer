import { getSession } from "@/lib/auth/session";
import { toSafeMessage } from "@/lib/errors";
import { getImportErrorCsv } from "@/lib/services/leads/imports";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();

  if (!session) {
    return new Response("Sign in to download this report.", { status: 401 });
  }

  const { id } = await params;

  try {
    const { fileName, csv } = await getImportErrorCsv(session.user, id);
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "-");

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return new Response(toSafeMessage(error, "The report could not be downloaded."), {
      status: 400,
    });
  }
}
