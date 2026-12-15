import {
  clientIp,
  noStoreJson,
  withRecordingActor,
} from "@/lib/api/recordings-http";
import { getRecordingAccess } from "@/lib/services/recordings/recording-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Authorized playback. Returns a short-lived signed URL only after the
 * caller's role and call/lead scope have been checked server-side. The
 * grant is audited. No autoplay and no permanent URL.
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
      "play",
      clientIp(request),
    );
    return noStoreJson({
      url: access.url,
      expiresAt: access.expiresAt.toISOString(),
      mimeType: access.mimeType,
    });
  });
}
