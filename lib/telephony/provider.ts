import { exotelAdapter } from "./exotel";
import type { TelephonyProviderAdapter } from "./types";

export type { TelephonyProviderAdapter };

/** The single active provider for this POC. */
export function getTelephonyProvider(): TelephonyProviderAdapter {
  return exotelAdapter;
}
