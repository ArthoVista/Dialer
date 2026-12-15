/**
 * Security headers for every response (wired in next.config.ts).
 *
 * CSP notes: Next.js/React needs inline scripts/styles. The Google font is
 * self-hosted by next/font, so no external font origin is needed at runtime.
 * 'unsafe-eval' is included only outside production (Turbopack dev client).
 */
export interface SecurityHeader {
  key: string;
  value: string;
}

export function contentSecurityPolicy(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const isProd = env.NODE_ENV === "production";
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export function securityHeaders(
  env: NodeJS.ProcessEnv = process.env,
): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "x-content-type-options", value: "nosniff" },
    { key: "x-frame-options", value: "DENY" },
    { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
    {
      key: "permissions-policy",
      value: "camera=(), microphone=(), geolocation=()",
    },
    { key: "content-security-policy", value: contentSecurityPolicy(env) },
  ];
  if (env.NODE_ENV === "production") {
    headers.push({
      key: "strict-transport-security",
      value: "max-age=31536000; includeSubDomains",
    });
  }
  return headers;
}
