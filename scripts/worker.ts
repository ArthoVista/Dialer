/**
 * Stage 9 maintenance worker. Run as a separate persistent process:
 *
 *   WORKER_ENABLED=true npx tsx scripts/worker.ts
 *
 * Loops runMaintenanceSweep() on an interval with jitter. Refuses to start
 * unless WORKER_ENABLED=true (explicit deployment opt-in). One failed sweep
 * is logged and the loop continues. SIGTERM/SIGINT shut down cleanly.
 *
 * The worker NEVER initiates calls, reserves leads, or sends reminders.
 * When it is not running, the app works exactly as in Stage 8 (reservation
 * expiry and presence still happen opportunistically on user actions).
 */
import "dotenv/config";

import { log, errorName, newCorrelationId } from "@/lib/observability/logger";
import { runMaintenanceSweep } from "@/lib/services/maintenance/maintenance-service";

const DEFAULT_INTERVAL_MS = 60_000;

function intervalMs(): number {
  const raw = Number(process.env.WORKER_INTERVAL_MS ?? DEFAULT_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 5_000 ? raw : DEFAULT_INTERVAL_MS;
}

async function tick(): Promise<void> {
  const correlationId = newCorrelationId();
  try {
    const report = await runMaintenanceSweep();
    log("info", "maintenance_sweep_done", { ...report }, correlationId);
  } catch (error) {
    log("error", "maintenance_sweep_failed", { errorName: errorName(error) }, correlationId);
  }
}

async function main(): Promise<void> {
  if (process.env.WORKER_ENABLED !== "true") {
    log("error", "worker_refused_to_start", {
      reason: "WORKER_ENABLED must be true to run the worker.",
    });
    process.exit(1);
  }

  const every = intervalMs();
  log("info", "worker_started", { intervalMs: every });

  let timer: NodeJS.Timeout | null = null;
  const schedule = () => {
    const jitter = Math.floor(Math.random() * 5_000);
    timer = setTimeout(async () => {
      await tick();
      schedule();
    }, every + jitter);
  };

  const shutdown = (signal: string) => {
    log("info", "worker_stopping", { signal });
    if (timer) clearTimeout(timer);
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  await tick();
  schedule();
}

void main();
