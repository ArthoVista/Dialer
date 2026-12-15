/**
 * Recording presentation helpers shared by the UI and tests. Pure functions:
 * no database, no provider calls.
 */
import type { CallRecordingStatus } from "@/lib/generated/prisma/enums";

export interface RecordingStateText {
  label: string;
  description: string;
  tone: "success" | "info" | "warning" | "destructive" | "outline";
  playable: boolean;
  downloadable: boolean;
}

export function describeRecordingState(
  status: CallRecordingStatus,
  failureReason?: string | null,
): RecordingStateText {
  switch (status) {
    case "AVAILABLE":
      return {
        label: "Available",
        description: "Stored privately. Playback is authorized on each request.",
        tone: "success",
        playable: true,
        downloadable: true,
      };
    case "PENDING":
      return {
        label: "Pending",
        description: "The recording is queued for secure download.",
        tone: "info",
        playable: false,
        downloadable: false,
      };
    case "PROCESSING":
      return {
        label: "Processing",
        description:
          "The provider has not delivered the audio yet. The worker retries.",
        tone: "info",
        playable: false,
        downloadable: false,
      };
    case "FAILED":
      return {
        label: "Failed",
        description:
          failureReason && failureReason.trim()
            ? failureReason.trim().slice(0, 300)
            : "The recording could not be retrieved.",
        tone: "destructive",
        playable: false,
        downloadable: false,
      };
    case "DELETED":
      return {
        label: "Deleted",
        description: "This recording expired under the retention policy or was deleted.",
        tone: "outline",
        playable: false,
        downloadable: false,
      };
    case "EXPIRED":
      return {
        label: "Expired",
        description: "This recording expired under the retention policy.",
        tone: "outline",
        playable: false,
        downloadable: false,
      };
    case "NOT_AVAILABLE":
    default:
      return {
        label: "Not available",
        description: "No recording is available for this call.",
        tone: "outline",
        playable: false,
        downloadable: false,
      };
  }
}
