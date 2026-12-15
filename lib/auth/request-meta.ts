import { headers } from "next/headers";

export interface RequestMeta {
  ipAddress: string;
  userAgent: string | null;
}

/**
 * Best-effort request metadata. Forwarded headers are only trustworthy behind a
 * proxy that overwrites them; the value is recorded for audit, not authz.
 */
export async function getRequestMeta(): Promise<RequestMeta> {
  const headerStore = await headers();
  const forwarded = headerStore.get("x-forwarded-for");
  const ipAddress =
    forwarded?.split(",")[0]?.trim() ||
    headerStore.get("x-real-ip")?.trim() ||
    "unknown";

  return {
    ipAddress: ipAddress.slice(0, 64),
    userAgent: headerStore.get("user-agent")?.slice(0, 400) ?? null,
  };
}
