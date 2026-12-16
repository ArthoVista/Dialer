import { createHash, createHmac } from "node:crypto";

import type {
  RecordingS3Config,
  RecordingStorageDriver,
  StorageConnectionTestResult,
  StorageProviderId,
} from "../types";

/**
 * Shared S3-compatible signing client (AWS Signature Version 4).
 *
 * One implementation serves AWS S3, Cloudflare R2, Backblaze B2 and Wasabi.
 * Provider adapters only supply endpoint, region, bucket, credentials and
 * addressing style. Requests use path-style addressing when configured.
 * Errors never include credentials, object keys or signed URLs.
 */

const SERVICE = "s3";
const ALGORITHM = "AWS4-HMAC-SHA256";
const REQUEST_TIMEOUT_MS = 30_000;
const PROBE_PREFIX = "_healthcheck/telephony-";

export type StorageErrorReason = "HTTP" | "NETWORK" | "TIMEOUT";

export class StorageError extends Error {
  readonly status: number;
  readonly reason: StorageErrorReason;
  constructor(status: number, reason: StorageErrorReason = "HTTP") {
    super("Recording storage request failed.");
    this.name = "StorageError";
    this.status = status;
    this.reason = reason;
  }
}

function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodePath(path: string): string {
  return path
    .split("/")
    .map((segment) => rfc3986(segment))
    .join("/");
}

function amzDate(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function providerOf(config: RecordingS3Config): StorageProviderId {
  return config.provider ?? "s3";
}

interface Target {
  host: string;
  objectPath: string;
  requestUrl: string;
  endpointUrl: URL;
}

function resolveTarget(config: RecordingS3Config, key: string): Target {
  const endpointUrl = new URL(config.endpoint);
  const basePath = endpointUrl.pathname.replace(/\/+$/, "");
  if (config.forcePathStyle) {
    const objectPath = `${basePath}/${config.bucket}/${key}`.replace(
      /\/{2,}/g,
      "/",
    );
    return {
      host: endpointUrl.host,
      objectPath,
      requestUrl: `${endpointUrl.protocol}//${endpointUrl.host}${encodePath(objectPath)}`,
      endpointUrl,
    };
  }
  const host = `${config.bucket}.${endpointUrl.host}`;
  const objectPath = `${basePath}/${key}`.replace(/\/{2,}/g, "/");
  return {
    host,
    objectPath,
    requestUrl: `${endpointUrl.protocol}//${host}${encodePath(objectPath)}`,
    endpointUrl,
  };
}

function signingKey(config: RecordingS3Config, dateStamp: string): Buffer {
  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, SERVICE);
  return hmac(kService, "aws4_request");
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: string }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function signedRequest(
  config: RecordingS3Config,
  method: "PUT" | "DELETE" | "HEAD",
  key: string,
  body?: Uint8Array,
  contentType?: string,
): Promise<Response> {
  const target = resolveTarget(config, key);
  const now = new Date();
  const stamp = amzDate(now);
  const dateStamp = stamp.slice(0, 8);
  const payloadHash = sha256Hex(body ?? "");

  const headers: Record<string, string> = {
    host: target.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": stamp,
  };
  if (contentType) headers["content-type"] = contentType;

  const headerNames = Object.keys(headers).sort();
  const canonicalHeaders = headerNames
    .map((name) => `${name}:${headers[name]!.trim()}\n`)
    .join("");
  const signedHeaders = headerNames.join(";");
  const canonicalRequest = [
    method,
    encodePath(target.objectPath),
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${config.region}/${SERVICE}/aws4_request`;
  const stringToSign = [
    ALGORITHM,
    stamp,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = createHmac("sha256", signingKey(config, dateStamp))
    .update(stringToSign)
    .digest("hex");

  const requestHeaders: Record<string, string> = { ...headers };
  delete requestHeaders.host;
  requestHeaders.authorization =
    `${ALGORITHM} Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  // One retry for transient network or 429/5xx responses. Timeouts are not retried.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(target.requestUrl, {
        method,
        headers: requestHeaders,
        body: body ? new Uint8Array(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const reason: StorageErrorReason = isTimeoutError(error)
        ? "TIMEOUT"
        : "NETWORK";
      if (attempt === 0 && reason === "NETWORK") continue;
      throw new StorageError(0, reason);
    }
    if (attempt === 0 && isRetryableStatus(response.status)) continue;
    return response;
  }
  throw new StorageError(0, "NETWORK");
}

function safeFailureReason(error: unknown): string {
  if (error instanceof StorageError) {
    if (error.status === 0) {
      return error.reason === "TIMEOUT"
        ? "The storage endpoint timed out."
        : "The storage endpoint could not be reached.";
    }
    if (error.status === 401 || error.status === 403) {
      return `The provider rejected the credentials or permissions (HTTP ${error.status}).`;
    }
    if (error.status === 404) {
      return "The bucket or test object was not found.";
    }
    return `The provider returned an error (HTTP ${error.status}).`;
  }
  return "The storage connection test failed.";
}

function failedResult(
  provider: StorageProviderId,
  partial: Partial<StorageConnectionTestResult>,
  failureReason: string,
): StorageConnectionTestResult {
  return {
    provider,
    connection: false,
    bucketAccessible: partial.bucketAccessible ?? false,
    upload: partial.upload ?? false,
    head: partial.head ?? false,
    signedUrl: partial.signedUrl ?? false,
    delete: partial.delete ?? false,
    failureReason,
  };
}

async function probeConnection(
  config: RecordingS3Config,
  createSignedGetUrl: RecordingStorageDriver["createSignedGetUrl"],
  putObject: RecordingStorageDriver["putObject"],
  headObject: RecordingStorageDriver["headObject"],
  deleteObject: RecordingStorageDriver["deleteObject"],
): Promise<StorageConnectionTestResult> {
  const provider = providerOf(config);
  const partial: Partial<StorageConnectionTestResult> = {};
  const key = `${PROBE_PREFIX}${provider}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}.txt`;
  const bytes = new TextEncoder().encode("arthovista storage check");
  let created = false;

  try {
    try {
      await putObject({ key, bytes, contentType: "text/plain" });
      created = true;
      partial.upload = true;
    } catch (error) {
      const reason = safeFailureReason(error);
      // A 403 or 404 on upload means credentials, permissions or bucket failed.
      partial.bucketAccessible = false;
      return failedResult(provider, partial, reason);
    }

    try {
      const head = await headObject(key);
      if (!head.exists) {
        return failedResult(provider, partial, "The test object was not readable after upload.");
      }
      partial.head = true;
    } catch (error) {
      return failedResult(provider, partial, safeFailureReason(error));
    }

    try {
      const url = await createSignedGetUrl({
        key,
        expiresInSeconds: 60,
      });
      const response = await fetch(url, {
        method: "GET",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        return failedResult(
          provider,
          partial,
          `The provider did not accept the signed URL (HTTP ${response.status}).`,
        );
      }
      partial.signedUrl = true;
    } catch (error) {
      if (error instanceof StorageError) {
        return failedResult(provider, partial, safeFailureReason(error));
      }
      return failedResult(provider, partial, "The signed URL could not be verified.");
    }

    partial.bucketAccessible = true;

    try {
      await deleteObject(key);
    } catch (error) {
      return failedResult(provider, partial, safeFailureReason(error));
    }

    try {
      const after = await headObject(key);
      if (after.exists) {
        partial.delete = false;
        return failedResult(provider, partial, "The test object still exists after deletion.");
      }
      partial.delete = true;
      if (created) created = false;
    } catch (error) {
      return failedResult(provider, partial, safeFailureReason(error));
    }

    return {
      provider,
      connection: true,
      bucketAccessible: true,
      upload: true,
      head: true,
      signedUrl: true,
      delete: true,
      failureReason: null,
    };
  } finally {
    if (created) {
      try {
        await deleteObject(key);
      } catch {
        // Best-effort cleanup. Never log keys or provider responses.
      }
    }
  }
}

export function createS3CompatibleStorage(
  config: RecordingS3Config,
): RecordingStorageDriver {
  const provider = providerOf(config);

  async function createSignedGetUrl(input: {
    key: string;
    expiresInSeconds: number;
    downloadFileName?: string;
  }): Promise<string> {
    const target = resolveTarget(config, input.key);
    const now = new Date();
    const stamp = amzDate(now);
    const dateStamp = stamp.slice(0, 8);
    const scope = `${dateStamp}/${config.region}/${SERVICE}/aws4_request`;
    const expires = Math.max(
      1,
      Math.min(604800, Math.floor(input.expiresInSeconds)),
    );

    const query: Record<string, string> = {
      "X-Amz-Algorithm": ALGORITHM,
      "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
      "X-Amz-Date": stamp,
      "X-Amz-Expires": String(expires),
      "X-Amz-SignedHeaders": "host",
    };
    if (input.downloadFileName) {
      const safe = input.downloadFileName
        .replace(/[^A-Za-z0-9._-]/g, "_")
        .slice(0, 80);
      query["response-content-disposition"] = `attachment; filename="${safe}"`;
    }

    const canonicalQuery = Object.keys(query)
      .sort()
      .map((name) => `${rfc3986(name)}=${rfc3986(query[name]!)}`)
      .join("&");
    const canonicalRequest = [
      "GET",
      encodePath(target.objectPath),
      canonicalQuery,
      `host:${target.host}\n`,
      "host",
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const stringToSign = [
      ALGORITHM,
      stamp,
      scope,
      sha256Hex(canonicalRequest),
    ].join("\n");
    const signature = createHmac("sha256", signingKey(config, dateStamp))
      .update(stringToSign)
      .digest("hex");

    return `${target.requestUrl}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  const driver: RecordingStorageDriver = {
    provider,
    async putObject({ key, bytes, contentType }) {
      const response = await signedRequest(config, "PUT", key, bytes, contentType);
      if (!response.ok) throw new StorageError(response.status);
    },
    async deleteObject(key) {
      const response = await signedRequest(config, "DELETE", key);
      // S3 delete is idempotent: a missing object is already deleted.
      if (!response.ok && response.status !== 404) {
        throw new StorageError(response.status);
      }
    },
    async headObject(key) {
      const response = await signedRequest(config, "HEAD", key);
      if (response.status === 404) return { exists: false, size: null };
      if (!response.ok) throw new StorageError(response.status);
      const length = Number.parseInt(
        response.headers.get("content-length") ?? "",
        10,
      );
      return {
        exists: true,
        size: Number.isFinite(length) ? length : null,
      };
    },
    createSignedGetUrl,
    async createSignedPlaybackUrl({ key, expiresInSeconds }) {
      return createSignedGetUrl({ key, expiresInSeconds });
    },
    async createSignedDownloadUrl({
      key,
      expiresInSeconds,
      downloadFileName,
    }) {
      return createSignedGetUrl({ key, expiresInSeconds, downloadFileName });
    },
    async testConnection() {
      return probeConnection(
        config,
        createSignedGetUrl,
        driver.putObject,
        driver.headObject,
        driver.deleteObject,
      );
    },
  };

  return driver;
}
