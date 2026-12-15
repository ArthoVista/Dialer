import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Authenticated encryption for stored telephony credentials.
 *
 * AES-256-GCM. The key comes from SETTINGS_ENCRYPTION_KEY and never from the
 * database. Accepts standard base64 (32 bytes) or 64 hex characters.
 * Ciphertext format: v1.<iv>.<authTag>.<ciphertext> (base64 parts).
 *
 * This module is server-side only. It must never be imported by a client
 * component, and it never logs plaintext or key material.
 */

const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class SettingsCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsCryptoError";
  }
}

function readKey(): Buffer {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new SettingsCryptoError(
      "SETTINGS_ENCRYPTION_KEY is not set. Add a 32-byte base64 key to save or read secrets.",
    );
  }

  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else {
    key = Buffer.from(raw, "base64");
  }

  if (key.length !== KEY_BYTES) {
    throw new SettingsCryptoError(
      "SETTINGS_ENCRYPTION_KEY must be 32 bytes (base64) or 64 hex characters.",
    );
  }
  return key;
}

/** True when a usable key is present. Never returns the key or its length. */
export function isSettingsEncryptionConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!raw) return false;
  try {
    const parsed = /^[0-9a-fA-F]{64}$/.test(raw)
      ? Buffer.from(raw, "hex")
      : Buffer.from(raw, "base64");
    return parsed.length === KEY_BYTES;
  } catch {
    return false;
  }
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) throw new SettingsCryptoError("No value to encrypt.");
  const key = readKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

export function decryptSecret(payload: string): string {
  const key = readKey();
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new SettingsCryptoError("Stored secret has an unknown format.");
  }

  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new SettingsCryptoError("Stored secret is not valid.");
  }

  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SettingsCryptoError(
      "Stored secret could not be decrypted. Check SETTINGS_ENCRYPTION_KEY.",
    );
  }
}

/** Constant-time equality for a stored secret and a submitted value. */
export function secretEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
