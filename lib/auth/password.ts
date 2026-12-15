import { hash, verify } from "@node-rs/argon2";

/**
 * OWASP Argon2id recommendation: 19 MiB memory, 2 iterations, 1 lane.
 * Parameters are stored inside the PHC string, so future increases remain
 * verifiable for existing hashes.
 */
const HASH_OPTIONS = {
  // Argon2id. The const enum cannot be read under isolatedModules.
  algorithm: 2 as const,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, HASH_OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | undefined;

/**
 * Verifies against a throwaway hash when the account does not exist, so the
 * response time does not reveal whether an email is registered.
 */
export async function verifyAgainstDummyPassword(
  password: string,
): Promise<false> {
  dummyHashPromise ??= hashPassword("arthovista-timing-equalizer");
  const dummyHash = await dummyHashPromise;
  await verifyPassword(dummyHash, password).catch(() => false);
  return false;
}
