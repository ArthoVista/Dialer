/**
 * Validation for provider-supplied recording URLs. The server must never
 * fetch an arbitrary URL handed to it by an unverified callback.
 */

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a === 0
  );
}

/** True when `host` equals an allowlist entry or is a subdomain of it. */
export function hostMatchesAllowlist(host: string, allowlist: string[]): boolean {
  const normalized = host.trim().toLowerCase().replace(/\.$/, "");
  if (!normalized) return false;
  for (const rawEntry of allowlist) {
    const entry = rawEntry.trim().toLowerCase().replace(/\.$/, "");
    if (!entry) continue;
    if (entry.startsWith("*.")) {
      const suffix = entry.slice(1); // ".example.com"
      if (normalized.endsWith(suffix) && normalized.length > suffix.length) {
        return true;
      }
    } else if (normalized === entry) {
      return true;
    }
  }
  return false;
}

export interface RecordingUrlCheck {
  ok: boolean;
  reason: string;
  host: string | null;
}

/**
 * Accept only HTTPS URLs on an allowlisted host. Rejects localhost, private
 * IPv4 literals, credentials in the URL, and non-default ports.
 */
export function checkRecordingUrl(
  raw: string | null | undefined,
  allowlist: string[],
): RecordingUrlCheck {
  const value = (raw ?? "").trim();
  if (!value) return { ok: false, reason: "No recording URL was provided.", host: null };

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "The recording URL is not valid.", host: null };
  }

  if (url.protocol !== "https:") {
    return { ok: false, reason: "Recording URLs must use HTTPS.", host: url.hostname };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Recording URLs must not contain credentials.", host: url.hostname };
  }
  if (url.port && url.port !== "443") {
    return { ok: false, reason: "Recording URLs must use the default HTTPS port.", host: url.hostname };
  }
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || isPrivateIpv4(host)) {
    return { ok: false, reason: "Recording URL host is not allowed.", host };
  }
  if (!hostMatchesAllowlist(host, allowlist)) {
    return { ok: false, reason: "Recording URL host is not on the allowlist.", host };
  }
  return { ok: true, reason: "Allowed.", host };
}
