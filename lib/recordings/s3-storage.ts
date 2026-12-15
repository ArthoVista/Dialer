import { createHash, createHmac } from "node:crypto";

import type { RecordingS3Config } from "./config";
import { getRecordingConfigStatus, getRecordingS3Config } from "./config";
import type { PrivateRecordingStorage } from "./storage";

/**
 * Minimal S3-compatible signing client (AWS Signature Version 4).
 *
 * Only the four operations this feature needs are implemented: PUT, DELETE,
 * HEAD and a query-signed GET. Requests use path-style addressing by default
 * so the same code works with S3 and private S3-compatible providers.
 * Errors never include credentials, object keys, or the signed URL.
 */

const SERVICE = "s3";
const ALGORITHM = "AWS4-HMAC-SHA256";

export class StorageError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Recording storage request failed.");
    this.name = "StorageError";
    this.status = status;
  }
}

function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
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
    const objectPath = `${basePath}/${config.bucket}/${key}`.replace(/\/{2,}/g, "/");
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

  let response: Response;
  try {
    response = await fetch(target.requestUrl, {
      method,
      headers: requestHeaders,
      body: body ? new Uint8Array(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new StorageError(0);
  }
  return response;
}

function createS3Storage(config: RecordingS3Config): PrivateRecordingStorage {
  return {
    provider: "s3",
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
      const length = Number.parseInt(response.headers.get("content-length") ?? "", 10);
      return {
        exists: true,
        size: Number.isFinite(length) ? length : null,
      };
    },
    async createSignedGetUrl({ key, expiresInSeconds, downloadFileName }) {
      const target = resolveTarget(config, key);
      const now = new Date();
      const stamp = amzDate(now);
      const dateStamp = stamp.slice(0, 8);
      const scope = `${dateStamp}/${config.region}/${SERVICE}/aws4_request`;
      const expires = Math.max(1, Math.min(604800, Math.floor(expiresInSeconds)));

      const query: Record<string, string> = {
        "X-Amz-Algorithm": ALGORITHM,
        "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
        "X-Amz-Date": stamp,
        "X-Amz-Expires": String(expires),
        "X-Amz-SignedHeaders": "host",
      };
      if (downloadFileName) {
        const safe = downloadFileName.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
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
    },
  };
}

let cached: { key: string; storage: PrivateRecordingStorage } | null = null;

/**
 * Current storage driver, or null when storage is not configured. The
 * feature reports NOT_CONFIGURED instead of pretending to store audio.
 * Callers pass the effective environment (environment + saved settings).
 */
export function getRecordingStorage(
  env: NodeJS.ProcessEnv = process.env,
): PrivateRecordingStorage | null {
  const status = getRecordingConfigStatus(env);
  if (status.storageProvider !== "s3") return null;
  const config = getRecordingS3Config(env);
  if (!config) return null;
  const key = [
    config.bucket,
    config.region,
    config.endpoint,
    config.forcePathStyle ? "1" : "0",
    config.accessKeyId,
    config.secretAccessKey,
  ].join("|");
  if (cached?.key !== key) cached = { key, storage: createS3Storage(config) };
  return cached.storage;
}

/** Test hook: clear the cached driver after changing environment values. */
export function resetRecordingStorageCache(): void {
  cached = null;
}

export { createS3Storage };
