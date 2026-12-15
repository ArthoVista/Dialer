/**
 * Private object storage for call recordings.
 *
 * The browser never receives an object key or a permanent URL. Only a
 * short-lived signed URL is created, and only after server-side
 * authorization. Binaries are never stored in PostgreSQL.
 */
export interface PrivateRecordingStorage {
  /** Safe provider label, e.g. "s3". */
  readonly provider: string;
  putObject(input: {
    key: string;
    bytes: Uint8Array;
    contentType: string;
  }): Promise<void>;
  deleteObject(key: string): Promise<void>;
  headObject(key: string): Promise<{ exists: boolean; size: number | null }>;
  createSignedGetUrl(input: {
    key: string;
    expiresInSeconds: number;
    downloadFileName?: string;
  }): Promise<string>;
}

/** Object key for one recording. Server-generated; no user input. */
export function recordingStorageKey(input: {
  callId: string;
  recordingId: string;
  extension?: string | null;
}): string {
  const extension = (input.extension ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  return `recordings/${input.callId}/${input.recordingId}${extension ? `.${extension}` : ""}`;
}
