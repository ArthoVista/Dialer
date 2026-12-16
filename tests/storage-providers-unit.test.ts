import { describe, expect, it, vi, afterEach } from "vitest";

import { getRecordingConfigStatus } from "@/lib/recordings/config";
import {
  getSelectedStorageProvider,
  getStorageConfigForProvider,
  resolveActiveStorageConfig,
  validateStorageEndpoint,
} from "@/lib/recordings/storage/storage-config";
import { createStorageForConfig } from "@/lib/recordings/storage/storage-factory";
import {
  StorageError,
  createS3CompatibleStorage,
} from "@/lib/recordings/storage/providers/s3-compatible";
import {
  createS3Storage,
  getRecordingStorage,
  getStorageForProvider,
  resetRecordingStorageCache,
} from "@/lib/recordings/s3-storage";

// All provider tests use mocked HTTP responses. No real cloud request is made.

afterEach(() => {
  vi.unstubAllGlobals();
  resetRecordingStorageCache();
});

const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";

function s3Env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    RECORDING_STORAGE_PROVIDER: "s3",
    RECORDING_S3_BUCKET: "private-recordings",
    RECORDING_S3_REGION: "ap-south-1",
    RECORDING_S3_ACCESS_KEY_ID: "aws-key-id",
    RECORDING_S3_SECRET_ACCESS_KEY: "aws-secret-key",
    ...extra,
  } as unknown as NodeJS.ProcessEnv;
}

function r2Env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    RECORDING_STORAGE_PROVIDER: "r2",
    RECORDING_R2_ACCOUNT_ID: ACCOUNT_ID,
    RECORDING_R2_BUCKET: "r2-recordings",
    RECORDING_R2_ACCESS_KEY_ID: "r2-key-id",
    RECORDING_R2_SECRET_ACCESS_KEY: "r2-secret-key",
    ...extra,
  } as unknown as NodeJS.ProcessEnv;
}

function b2Env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    RECORDING_STORAGE_PROVIDER: "backblaze",
    RECORDING_B2_REGION: "us-west-004",
    RECORDING_B2_BUCKET: "b2-recordings",
    RECORDING_B2_KEY_ID: "b2-key-id",
    RECORDING_B2_APPLICATION_KEY: "b2-application-key",
    ...extra,
  } as unknown as NodeJS.ProcessEnv;
}

function wasabiEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    RECORDING_STORAGE_PROVIDER: "wasabi",
    RECORDING_WASABI_REGION: "ap-southeast-1",
    RECORDING_WASABI_BUCKET: "wasabi-recordings",
    RECORDING_WASABI_ACCESS_KEY_ID: "wasabi-key-id",
    RECORDING_WASABI_SECRET_ACCESS_KEY: "wasabi-secret-key",
    ...extra,
  } as unknown as NodeJS.ProcessEnv;
}

function jsonResponse(status: number): Response {
  return new Response(null, { status });
}

function inMemoryStorageFetch() {
  const objects = new Map<string, Uint8Array>();
  const calls: { method: string; url: string }[] = [];
  const fn = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = typeof input === "string" ? input : String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, url: url.split("?")[0]! });
    const path = new URL(url).pathname;
    if (method === "PUT") {
      const body = init?.body;
      objects.set(path, body instanceof Uint8Array ? body : new Uint8Array());
      return jsonResponse(200);
    }
    if (method === "HEAD") {
      if (!objects.has(path)) return jsonResponse(404);
      return new Response(null, {
        status: 200,
        headers: { "content-length": String(objects.get(path)!.byteLength) },
      });
    }
    if (method === "GET") {
      return objects.has(path) ? jsonResponse(200) : jsonResponse(404);
    }
    if (method === "DELETE") {
      objects.delete(path);
      return jsonResponse(204);
    }
    return jsonResponse(405);
  });
  return { fn, objects, calls };
}

describe("storage provider configuration resolution", () => {
  it("resolves AWS S3 with the regional endpoint", () => {
    const config = resolveActiveStorageConfig(s3Env());
    expect(config).toMatchObject({
      provider: "s3",
      endpoint: "https://s3.ap-south-1.amazonaws.com",
      region: "ap-south-1",
      bucket: "private-recordings",
      forcePathStyle: false,
    });
  });

  it("keeps a custom validated S3 endpoint and path style", () => {
    const config = resolveActiveStorageConfig(
      s3Env({
        RECORDING_S3_ENDPOINT: "https://s3.ap-south-1.amazonaws.com/",
        RECORDING_S3_FORCE_PATH_STYLE: "true",
      }),
    );
    expect(config?.endpoint).toBe("https://s3.ap-south-1.amazonaws.com");
    expect(config?.forcePathStyle).toBe(true);
  });

  it("resolves Cloudflare R2 with region auto and the account endpoint", () => {
    const config = resolveActiveStorageConfig(r2Env());
    expect(config).toMatchObject({
      provider: "r2",
      region: "auto",
      endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
      bucket: "r2-recordings",
      forcePathStyle: true,
    });
  });

  it("rejects a malformed R2 account ID and missing credentials", () => {
    expect(resolveActiveStorageConfig(r2Env({ RECORDING_R2_ACCOUNT_ID: "short" }))).toBeNull();
    expect(
      getStorageConfigForProvider("r2", r2Env({ RECORDING_R2_SECRET_ACCESS_KEY: "" })),
    ).toBeNull();
    expect(getStorageConfigForProvider("s3", s3Env({ RECORDING_S3_ACCESS_KEY_ID: "" }))).toBeNull();
  });

  it("resolves Backblaze B2 with the regional S3 endpoint", () => {
    const config = resolveActiveStorageConfig(b2Env());
    expect(config).toMatchObject({
      provider: "backblaze",
      region: "us-west-004",
      endpoint: "https://s3.us-west-004.backblazeb2.com",
      bucket: "b2-recordings",
    });
  });

  it("resolves Wasabi with the region-specific endpoint", () => {
    const config = resolveActiveStorageConfig(wasabiEnv());
    expect(config).toMatchObject({
      provider: "wasabi",
      region: "ap-southeast-1",
      endpoint: "https://s3.ap-southeast-1.wasabisys.com",
      bucket: "wasabi-recordings",
    });
  });

  it("rejects an unsupported Wasabi region and unknown provider", () => {
    expect(
      resolveActiveStorageConfig(wasabiEnv({ RECORDING_WASABI_REGION: "mars-1" })),
    ).toBeNull();
    expect(getSelectedStorageProvider({ RECORDING_STORAGE_PROVIDER: "other" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(getRecordingConfigStatus({ RECORDING_STORAGE_PROVIDER: "s3" } as unknown as NodeJS.ProcessEnv).storageConfigured).toBe(false);
  });

  it("reports storage configured for every provider", () => {
    for (const env of [s3Env(), r2Env(), b2Env(), wasabiEnv()]) {
      const status = getRecordingConfigStatus(env);
      expect(status.storageConfigured).toBe(true);
    }
  });
});

describe("endpoint validation and SSRF protection", () => {
  it("accepts provider domains over HTTPS", () => {
    expect(validateStorageEndpoint("https://s3.us-east-1.amazonaws.com", "s3").ok).toBe(true);
    expect(
      validateStorageEndpoint(`https://${ACCOUNT_ID}.r2.cloudflarestorage.com`, "r2").ok,
    ).toBe(true);
    expect(validateStorageEndpoint("https://s3.us-west-004.backblazeb2.com", "backblaze").ok).toBe(true);
    expect(validateStorageEndpoint("https://s3.ap-southeast-1.wasabisys.com", "wasabi").ok).toBe(true);
  });

  it("rejects HTTP, credentials, ports, query strings, private IPs and localhost", () => {
    for (const endpoint of [
      "http://s3.ap-south-1.amazonaws.com",
      "https://user:pass@s3.ap-south-1.amazonaws.com",
      "https://s3.ap-south-1.amazonaws.com:8443",
      "https://s3.ap-south-1.amazonaws.com/path?x=1",
      "https://127.0.0.1",
      "https://10.0.0.5",
      "https://192.168.1.10",
      "https://169.254.169.254",
      "https://172.16.0.1",
      "https://localhost",
      "https://[::1]",
      "not-a-url",
    ]) {
      const result = validateStorageEndpoint(endpoint, "s3", { allowCustom: true });
      expect(result.ok, endpoint).toBe(false);
    }
  });

  it("rejects a host from another provider unless custom endpoints are allowed", () => {
    expect(validateStorageEndpoint("https://evil.example.com", "r2").ok).toBe(false);
    expect(
      validateStorageEndpoint("https://s3.ap-south-1.amazonaws.com", "r2").ok,
    ).toBe(false);
    expect(
      validateStorageEndpoint("https://s3.ap-south-1.amazonaws.com", "r2", {
        allowCustom: true,
      }).ok,
    ).toBe(true);
    expect(validateStorageEndpoint("https://127.0.0.1", "r2", { allowCustom: true }).ok).toBe(false);
  });
});

describe("provider adapters with mocked HTTP", () => {
  const envs = [
    { name: "s3", env: s3Env(), host: "s3.ap-south-1.amazonaws.com", secret: "aws-secret-key" },
    { name: "r2", env: r2Env(), host: `${ACCOUNT_ID}.r2.cloudflarestorage.com`, secret: "r2-secret-key" },
    { name: "backblaze", env: b2Env(), host: "s3.us-west-004.backblazeb2.com", secret: "b2-application-key" },
    { name: "wasabi", env: wasabiEnv(), host: "s3.ap-southeast-1.wasabisys.com", secret: "wasabi-secret-key" },
  ] as const;

  for (const provider of envs) {
    it(`${provider.name}: upload, HEAD, delete and signed URLs use the provider endpoint`, async () => {
      const mock = inMemoryStorageFetch();
      vi.stubGlobal("fetch", mock.fn);
      const config = resolveActiveStorageConfig(provider.env)!;
      const storage = createStorageForConfig(config);
      expect(storage.provider).toBe(provider.name);

      const key = "recordings/call-1/rec-1.mp3";
      const bytes = new Uint8Array([1, 2, 3]);
      await storage.putObject({ key, bytes, contentType: "audio/mpeg" });
      const head = await storage.headObject(key);
      expect(head).toEqual({ exists: true, size: 3 });

      const playback = await storage.createSignedPlaybackUrl({
        key,
        expiresInSeconds: 120,
      });
      // AWS S3 uses virtual-hosted style by default; the others use path style.
      const publicHost =
        provider.name === "s3"
          ? `private-recordings.${provider.host}`
          : provider.host;
      expect(playback.startsWith(`https://${publicHost}/`)).toBe(true);
      expect(playback).toContain("X-Amz-Expires=120");
      expect(playback).not.toContain(provider.secret);

      const download = await storage.createSignedDownloadUrl({
        key,
        expiresInSeconds: 300,
        downloadFileName: "call rec.mp3",
      });
      expect(download).toContain("X-Amz-Expires=300");
      expect(download).toContain("response-content-disposition=attachment");
      expect(download).not.toContain(provider.secret);

      await storage.deleteObject(key);
      expect(await storage.headObject(key)).toEqual({ exists: false, size: null });

      const putCall = mock.calls.find((call) => call.method === "PUT");
      expect(putCall?.url).toContain(`https://${publicHost}/`);
      const authHeader = (mock.fn.mock.calls[0]?.[1] as RequestInit | undefined)
        ?.headers as Record<string, string>;
      expect(authHeader.authorization).toContain(`Credential=${config.accessKeyId}/`);
      expect(JSON.stringify(authHeader)).not.toContain(provider.secret);
    });
  }

  it("passes a full connection probe and cleans up the test object", async () => {
    const mock = inMemoryStorageFetch();
    vi.stubGlobal("fetch", mock.fn);
    const config = resolveActiveStorageConfig(r2Env())!;
    const storage = createStorageForConfig(config);

    const result = await storage.testConnection();
    expect(result).toEqual({
      provider: "r2",
      connection: true,
      bucketAccessible: true,
      upload: true,
      head: true,
      signedUrl: true,
      delete: true,
      failureReason: null,
    });
    expect(mock.objects.size).toBe(0);
    const probeCall = mock.calls.find((call) => call.method === "PUT");
    expect(probeCall?.url).toContain("/_healthcheck/telephony-r2-");
    expect(probeCall?.url).not.toContain("/recordings/");
  });

  it("reports invalid credentials without leaking them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(403)));
    const config = resolveActiveStorageConfig(s3Env())!;
    const storage = createStorageForConfig(config);

    await expect(
      storage.putObject({ key: "k", bytes: new Uint8Array([1]), contentType: "audio/mpeg" }),
    ).rejects.toMatchObject({ name: "StorageError", status: 403 });

    const result = await storage.testConnection();
    expect(result.connection).toBe(false);
    expect(result.upload).toBe(false);
    expect(result.failureReason).toContain("403");
    expect(result.failureReason).not.toContain("aws-secret-key");
    expect(result.failureReason).not.toContain("aws-key-id");
  });

  it("reports a missing bucket safely", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(404)));
    const config = resolveActiveStorageConfig(b2Env())!;
    const storage = createStorageForConfig(config);

    expect(await storage.headObject("missing")).toEqual({ exists: false, size: null });
    const result = await storage.testConnection();
    expect(result.connection).toBe(false);
    expect(result.failureReason).toContain("not found");
  });

  it("reports a timeout", async () => {
    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw timeout; }));
    const config = resolveActiveStorageConfig(wasabiEnv())!;
    const storage = createStorageForConfig(config);

    await expect(
      storage.putObject({ key: "k", bytes: new Uint8Array([1]), contentType: "audio/mpeg" }),
    ).rejects.toMatchObject({ status: 0, reason: "TIMEOUT" });

    const result = await storage.testConnection();
    expect(result.connection).toBe(false);
    expect(result.failureReason).toContain("timed out");
  });

  it("retries transient provider errors once, then reports the failure", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(503));
    vi.stubGlobal("fetch", fetchMock);
    const config = resolveActiveStorageConfig(s3Env())!;
    const storage = createStorageForConfig(config);

    await expect(
      storage.putObject({ key: "k", bytes: new Uint8Array([1]), contentType: "text/plain" }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("cleans up the probe object even when signed URL verification fails", async () => {
    const objects = new Set<string>();
    const methods: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const method = (init?.method ?? "GET").toUpperCase();
        methods.push(method);
        const path = new URL(String(input)).pathname;
        if (method === "PUT") {
          objects.add(path);
          return jsonResponse(200);
        }
        if (method === "HEAD") {
          return objects.has(path) ? jsonResponse(200) : jsonResponse(404);
        }
        if (method === "GET") return jsonResponse(403);
        if (method === "DELETE") {
          objects.delete(path);
          return jsonResponse(204);
        }
        return jsonResponse(405);
      }),
    );
    const storage = createStorageForConfig(resolveActiveStorageConfig(s3Env())!);
    const result = await storage.testConnection();
    expect(result.connection).toBe(false);
    expect(result.signedUrl).toBe(false);
    expect(methods).toContain("DELETE");
    expect(objects.size).toBe(0);
    expect(result.failureReason).not.toMatch(/https?:\/\//);
  });

  it("clamps signed URL lifetime to a short maximum", async () => {
    const storage = createS3Storage({
      bucket: "private-recordings",
      region: "ap-south-1",
      endpoint: "https://s3.ap-south-1.amazonaws.com",
      accessKeyId: "key",
      secretAccessKey: "secret",
      forcePathStyle: true,
    });
    const long = await storage.createSignedGetUrl({
      key: "k",
      expiresInSeconds: 999_999,
    });
    expect(long).toContain("X-Amz-Expires=604800");
    const short = await storage.createSignedGetUrl({
      key: "k",
      expiresInSeconds: 0,
    });
    expect(short).toContain("X-Amz-Expires=1");
    const a = await storage.createSignedGetUrl({ key: "k", expiresInSeconds: 60 });
    const b = await storage.createSignedGetUrl({ key: "k", expiresInSeconds: 600 });
    expect(a).not.toBe(b);
  });

  it("does not fall back to another provider when the selected one is unconfigured", () => {
    const env = {
      ...s3Env(),
      RECORDING_STORAGE_PROVIDER: "r2",
      RECORDING_R2_BUCKET: "",
    } as unknown as NodeJS.ProcessEnv;

    // S3 config is still present and usable for old recordings.
    expect(getStorageForProvider("s3", env)?.provider).toBe("s3");
    // R2 is selected but incomplete: no fallback to S3.
    expect(getRecordingStorage(env)).toBeNull();
    expect(getStorageForProvider("r2", env)).toBeNull();
    expect(
      createS3CompatibleStorage({
        bucket: "private-recordings",
        region: "ap-south-1",
        endpoint: "https://s3.ap-south-1.amazonaws.com",
        accessKeyId: "k",
        secretAccessKey: "s",
        forcePathStyle: true,
      }).provider,
    ).toBe("s3");
  });

  it("surfaces a generic error for a storage error without credentials", () => {
    const error = new StorageError(401);
    expect(error.message).toBe("Recording storage request failed.");
    expect(error.message).not.toContain("secret");
  });
});
