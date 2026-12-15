import { noStoreJson, withRecordingActor } from "@/lib/api/recordings-http";
import { getRecordingMetadata } from "@/lib/services/recordings/recording-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Recording metadata for one authorized recording. No object key, signed URL
 * or provider credential is ever included.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return withRecordingActor(request, async (actor) => {
    const recording = await getRecordingMetadata(actor, id);
    return noStoreJson({
      id: recording.id,
      callId: recording.callId,
      status: recording.status,
      durationSeconds: recording.durationSeconds,
      mimeType: recording.mimeType,
      fileSizeBytes: recording.fileSizeBytes,
      recordedAt: recording.recordedAt?.toISOString() ?? null,
      availableAt: recording.availableAt?.toISOString() ?? null,
      retentionExpiresAt: recording.retentionExpiresAt?.toISOString() ?? null,
      failureReason: recording.failureReason,
      deletedAt: recording.deletedAt?.toISOString() ?? null,
      createdAt: recording.createdAt.toISOString(),
    });
  });
}
