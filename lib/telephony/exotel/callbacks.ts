/**
 * Build the StatusCallback URL that is sent to Exotel.
 *
 * EXOTEL_WEBHOOK_URL (or the app URL fallback) can be a base URL or already
 * the full webhook URL. The webhook path is added only when it is missing, so
 * both forms produce one canonical callback URL.
 *
 * Exotel sends no signature and cannot send custom headers. When a shared
 * webhook secret is configured, it is added as a `?token=` query value so the
 * webhook handler can verify it (constant-time compare). Never log the result.
 */
export const EXOTEL_STATUS_CALLBACK_PATH = "/api/telephony/webhooks/exotel";

export function buildExotelStatusCallbackUrl(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const raw =
    env.EXOTEL_WEBHOOK_URL?.trim() ||
    env.NEXT_PUBLIC_APP_URL?.trim() ||
    env.APP_URL?.trim() ||
    "";
  if (!raw) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const currentPath = url.pathname.replace(/\/+$/, "");
  url.pathname = currentPath.endsWith(EXOTEL_STATUS_CALLBACK_PATH)
    ? currentPath
    : `${currentPath}${EXOTEL_STATUS_CALLBACK_PATH}`;

  const secret = env.EXOTEL_WEBHOOK_SECRET?.trim();
  if (secret) url.searchParams.set("token", secret);

  return url.toString();
}
