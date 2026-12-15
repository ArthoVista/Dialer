import {
  clientIp,
  noStoreJson,
  withRecordingActor,
} from "@/lib/api/recordings-http";
import { getRecordingAccess } from "@/lib/services/recordings/recording-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Authorized download. Same scope checks as playback, plus the dedicated
 * recordings.download permission. Returns a short-lived URL with an
 * attachment disposition. The grant is audited.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withRecordingActor(request, async (actor) => {
    const access = await getRecordingAccess(
      actor,
      id,
      "download",
      clientIp(request),
    );
    return noStoreJson({
      url: access.url,
      expiresAt: access.expiresAt.toISOString(),
      mimeType: access.mimeType,
      fileName: access.fileName,
    });
  });
}
