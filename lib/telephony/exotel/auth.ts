import { createHash, timingSafeEqual } from "node:crypto";

/** HTTP Basic header value. Server-side only; never log the result. */
export function basicAuthHeader(apiKey: string, apiToken: string): string {
  return `Basic ${Buffer.from(`${apiKey}:${apiToken}`, "utf8").toString("base64")}`;
}

/** Constant-time string compare for webhook shared secrets. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}
