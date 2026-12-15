export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVALID"
  | "RATE_LIMITED";

export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Safe user-facing message. Never returns stack traces or database details. */
export function toSafeMessage(
  error: unknown,
  fallback = "Something went wrong. Try again.",
): string {
  if (isAppError(error)) {
    return error.message;
  }

  return fallback;
}
