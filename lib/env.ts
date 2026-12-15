/**
 * Server environment validation. Messages name variables only — never values.
 *
 * Required (errors): DATABASE_URL, AUTH_SECRET (>= 32 chars).
 * Optional integrations (warnings): Exotel keys, webhook secret, app URL.
 * Missing optional integrations must not stop boot: the app stays usable in
 * preview/no-telephony mode and reports "Not configured" in the UI.
 */
export interface EnvValidation {
  errors: string[];
  warnings: string[];
}

const EXOTEL_CORE = ["EXOTEL_API_KEY", "EXOTEL_API_TOKEN", "EXOTEL_ACCOUNT_SID"];

export function validateServerEnv(
  env: NodeJS.ProcessEnv = process.env,
): EnvValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const get = (name: string) => env[name]?.trim() || null;

  if (!get("DATABASE_URL")) errors.push("DATABASE_URL is not set.");
  const secret = get("AUTH_SECRET");
  if (!secret) errors.push("AUTH_SECRET is not set.");
  else if (secret.length < 32)
    errors.push("AUTH_SECRET must be at least 32 characters.");

  for (const name of EXOTEL_CORE) {
    if (!get(name)) warnings.push(`${name} is not set (telephony stays unconfigured).`);
  }
  if (get("EXOTEL_WEBHOOK_URL") && !get("EXOTEL_WEBHOOK_SECRET")) {
    warnings.push("EXOTEL_WEBHOOK_SECRET is not set; webhook secret checks are off.");
  }
  if (!get("APP_URL") && !get("NEXT_PUBLIC_APP_URL")) {
    warnings.push("APP_URL is not set.");
  }
  return { errors, warnings };
}

let asserted = false;

/** Fail fast with variable names only. Called lazily on first DB use. */
export function assertServerEnv(): void {
  if (asserted) return;
  const { errors } = validateServerEnv();
  if (errors.length > 0) {
    throw new Error(`Server configuration error: ${errors.join(" ")}`);
  }
  asserted = true;
}
