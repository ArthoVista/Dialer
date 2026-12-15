import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/lib/generated/prisma/client";
import { assertServerEnv } from "@/lib/env";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function createPrismaClient() {
  // Clear startup failure naming variables only (never values). Exotel
  // absence is a warning inside validateServerEnv, not an error.
  assertServerEnv();
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const adapter = new PrismaPg({
    connectionString,
    // Pool guidance: default max 10 per process. Budget connections as
    // (web processes + worker) x pool, or set ?connection_limit= / use
    // PgBouncer in transaction mode for hosted Postgres. See deployment doc.
    max: Number(process.env.DATABASE_POOL_MAX ?? 10) || 10,
  });

  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
