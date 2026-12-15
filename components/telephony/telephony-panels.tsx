"use client";

import { useState, useTransition } from "react";
import { Activity, PhoneCall } from "lucide-react";

import {
  requestTestCallAction,
  runTelephonyHealthCheckAction,
} from "@/lib/actions/telephony";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TelephonyHealthCheckButton() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="space-y-2 px-5 py-4">
      <Button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await runTelephonyHealthCheckAction();
            setMessage(result.message ?? null);
          })
        }
      >
        <Activity className="mr-2 h-4 w-4" />
        {pending ? "Checking…" : "Run health check"}
      </Button>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
    </div>
  );
}

export function TelephonyTestCallPanel({ enabled }: { enabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [destination, setDestination] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  return (
    <Panel
      title="Controlled test call"
      description="Administrator-only proof-of-concept call to the one verified test number configured on the server. It never calls CRM leads or campaigns, and it never runs automatically."
    >
      <div className="space-y-3 px-5 py-4">
        <div className="space-y-2">
          <label htmlFor="test-call-number" className="block text-xs font-medium">
            Test number (E.164)
          </label>
          <Input
            id="test-call-number"
            inputMode="tel"
            placeholder="+91…"
            value={destination}
            disabled={!enabled || pending}
            onChange={(event) => setDestination(event.target.value)}
          />
        </div>
        <Button
          type="button"
          disabled={!enabled || pending || !destination.trim()}
          onClick={() =>
            startTransition(async () => {
              const result = await requestTestCallAction(destination.trim());
              setMessage(result.message ?? null);
            })
          }
        >
          <PhoneCall className="mr-2 h-4 w-4" />
          {pending ? "Placing call…" : "Place test call"}
        </Button>
        {!enabled ? (
          <p className="text-sm text-muted-foreground">
            Test calls are disabled until Exotel credentials, a caller ID,
            an agent number, and a verified test number are configured and{" "}
            <code className="mx-1">EXOTEL_TEST_CALL_ENABLED=true</code> is
            set on the server.
          </p>
        ) : null}
        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      </div>
    </Panel>
  );
}
