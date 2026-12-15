import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { TelephonySettingsClient } from "@/components/settings/telephony-settings-form";
import { Panel } from "@/components/shared/panel";
import { TelephonyTestCallPanel } from "@/components/telephony/telephony-panels";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { getTelephonySettingsView } from "@/lib/services/settings/telephony-settings-service";
import { getTelephonyStatus } from "@/lib/services/telephony";

export const metadata: Metadata = {
  title: "Telephony",
};

export default async function TelephonySettingsPage() {
  const actor = await requireUser();

  if (!can(actor.role, "telephony.view")) {
    notFound();
  }

  const user = { id: actor.id, role: actor.role };
  const [view, status] = await Promise.all([
    getTelephonySettingsView(user),
    getTelephonyStatus(user),
  ]);

  const testCallEnabled =
    status.configured &&
    status.testCallEnabled &&
    status.callerIdConfigured &&
    status.agentFromConfigured &&
    status.testNumberConfigured;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Telephony integration"
        description="Editable Exotel, calling and recording configuration. Secrets are encrypted at rest and never returned to the browser. Environment-managed values stay read-only."
      />

      <TelephonySettingsClient initialView={view} />

      <TelephonyTestCallPanel enabled={testCallEnabled} />

      <Panel
        title="Setup and go-live notes"
        description="Configuration alone does not prove provider capability."
      >
        <div className="space-y-2 px-5 py-4 text-sm text-muted-foreground">
          <p>
            Environment variables take precedence over saved settings. If an
            environment variable is set, its field is read-only here.
          </p>
          <p>
            Calling still needs a verified Exotel account, an owned ExoPhone,
            an agent number, a public HTTPS webhook, a successful connection
            test and valid calling hours.
          </p>
          <p>
            Recording still needs private storage, a successful storage probe,
            recorded compliance approval and one verified real recording.
            Retention days are a setting, not an approved legal policy.
          </p>
          <p>
            Importing a lead phone number does not prove consent to call.
            Verify TRAI, DND, consent, calling-hour and recording rules with
            qualified advisers before production use.
          </p>
        </div>
      </Panel>
    </div>
  );
}
