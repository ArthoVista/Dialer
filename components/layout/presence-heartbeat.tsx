"use client";

import * as React from "react";

const HEARTBEAT_INTERVAL_MS = 60_000;

/**
 * A tab cannot prove a person is at their desk. Heartbeats only refresh the
 * stored timestamp; presence is always read from the database server-side.
 */
export function PresenceHeartbeat() {
  React.useEffect(() => {
    let cancelled = false;

    const sendHeartbeat = async () => {
      if (document.visibilityState === "hidden") return;

      try {
        await fetch("/api/presence/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        });
      } catch {
        // The next tick retries; presence staleness is handled server-side.
      }
    };

    if (!cancelled) {
      void sendHeartbeat();
    }

    const timer = window.setInterval(() => {
      if (!cancelled) void sendHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") void sendHeartbeat();
    };

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
}
