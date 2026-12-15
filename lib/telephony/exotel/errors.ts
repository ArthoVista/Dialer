/** Sanitized provider error. Messages never include secrets or raw bodies. */
export class ProviderError extends Error {
  readonly code: "NOT_CONFIGURED" | "AUTH" | "BAD_REQUEST" | "RATE_LIMITED" | "NOT_FOUND" | "UPSTREAM" | "UNKNOWN";
  readonly httpStatus?: number;

  constructor(
    code: ProviderError["code"],
    message: string,
    httpStatus?: number,
  ) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const SAFE_MESSAGES: Record<number, string> = {
  400: "Exotel rejected the request. Check the phone numbers and caller ID format.",
  401: "Exotel rejected the credentials. Check the API key and token.",
  402: "Exotel account limit or balance problem. Contact the account administrator.",
  403: "Exotel denied access. Check the Account SID, API key, region, and account permissions.",
  404: "Exotel could not find the account or resource. Check the account SID and region.",
  409: "Exotel reported a conflict (for example, the agent device is busy or off).",
  429: "Exotel rate limit reached. Try again in a minute.",
};

export function providerErrorFromResponse(
  httpStatus: number,
  bodyText: string,
): ProviderError {
  let providerMessage = "";
  try {
    const parsed = JSON.parse(bodyText) as {
      RestException?: { Message?: string };
    };
    providerMessage = parsed.RestException?.Message ?? "";
  } catch {
    providerMessage = "";
  }

  const safe = SAFE_MESSAGES[httpStatus];
  const message =
    httpStatus >= 500
      ? "Exotel is unavailable right now. Try again later."
      : (safe ?? `Exotel returned an error (HTTP ${httpStatus}).`);

  const code: ProviderError["code"] =
    httpStatus === 401 || httpStatus === 403
      ? "AUTH"
      : httpStatus === 400
        ? "BAD_REQUEST"
        : httpStatus === 404
          ? "NOT_FOUND"
          : httpStatus === 429
            ? "RATE_LIMITED"
            : httpStatus >= 500
              ? "UPSTREAM"
              : "UNKNOWN";

  const error = new ProviderError(code, message, httpStatus);
  // Keep the provider's own short message for server-side debugging only.
  // It is never sent to the browser and never logged with credentials.
  if (providerMessage && providerMessage.length <= 200) {
    (error as { providerMessage?: string }).providerMessage = providerMessage;
  }
  return error;
}
