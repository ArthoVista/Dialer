export interface NormalizedPhone {
  ok: true;
  /** Digits with country code, no plus or spaces. Used for duplicate checks. */
  normalized: string;
  /** Display form shown in the UI. */
  display: string;
}

export interface InvalidPhone {
  ok: false;
  message: string;
}

export type PhoneResult = NormalizedPhone | InvalidPhone;

/**
 * Normalises Indian numbers to 91XXXXXXXXXX while keeping other country codes
 * distinct. No unique database constraint is placed on the result: duplicate
 * review is a business decision, not a database error.
 */
export function normalizePhone(raw: string): PhoneResult {
  const input = raw.trim();

  if (!input) {
    return { ok: false, message: "Enter a phone number." };
  }

  const hasPlus = input.startsWith("+");
  let digits = input.replace(/\D/g, "");

  if (!digits) {
    return { ok: false, message: "Enter a valid phone number." };
  }

  if (hasPlus) {
    if (digits.length < 8 || digits.length > 15) {
      return { ok: false, message: "Enter a phone number with 8 to 15 digits." };
    }
  } else if (digits.length === 10) {
    digits = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = `91${digits.slice(1)}`;
  } else if (digits.length === 12 && digits.startsWith("91")) {
    // Already in country-code form.
  } else {
    return {
      ok: false,
      message: "Use a 10-digit Indian number or include a country code.",
    };
  }

  if (digits.startsWith("91") && digits.length !== 12) {
    return { ok: false, message: "Indian numbers must have 10 digits." };
  }

  if (digits.length < 8 || digits.length > 15) {
    return { ok: false, message: "Enter a phone number with 8 to 15 digits." };
  }

  const display = digits.startsWith("91") && digits.length === 12
    ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
    : `+${digits}`;

  return { ok: true, normalized: digits, display };
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const value = raw?.trim().toLowerCase();
  return value ? value : null;
}
