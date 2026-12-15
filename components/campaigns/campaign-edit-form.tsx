"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateCampaignAction } from "@/lib/actions/campaigns";
import {
  CAMPAIGN_PRIORITIES,
  CAMPAIGN_PRIORITY_LABELS,
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_LABELS,
  DEFAULT_TIMEZONE,
} from "@/lib/campaigns/constants";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

export interface CampaignEditValues {
  id: string;
  name: string;
  campaignCode: string;
  description: string;
  objective: string;
  campaignType: string;
  priority: string;
  startDate: string;
  endDate: string;
  timezone: string;
}

export function CampaignEditForm({ campaign }: { campaign: CampaignEditValues }) {
  const router = useRouter();
  const [values, setValues] = React.useState(campaign);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  function set(key: keyof CampaignEditValues, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const result = await updateCampaignAction(campaign.id, {
        name: values.name,
        campaignCode: values.campaignCode,
        description: values.description,
        objective: values.objective,
        campaignType: values.campaignType,
        priority: values.priority,
        startDate: values.startDate || undefined,
        endDate: values.endDate || undefined,
        timezone: values.timezone,
      });

      if (!result.ok) {
        setError(result.message ?? "The campaign could not be updated.");
        return;
      }

      setMessage("Campaign updated.");
      router.refresh();
    } catch {
      setError("The campaign could not be updated. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 px-5 py-5">
      {error ? <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{error}</p> : null}
      {message ? <p role="status" className="rounded-lg border border-success/20 bg-success/10 px-3 py-2 text-[13px] text-success">{message}</p> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="edit-name" className="mb-1 block text-xs font-medium">Campaign name *</label>
          <Input id="edit-name" value={values.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div>
          <label htmlFor="edit-code" className="mb-1 block text-xs font-medium">Campaign code *</label>
          <Input id="edit-code" value={values.campaignCode} onChange={(e) => set("campaignCode", e.target.value.toUpperCase())} />
        </div>
        <div>
          <label htmlFor="edit-type" className="mb-1 block text-xs font-medium">Campaign type *</label>
          <select id="edit-type" value={values.campaignType} onChange={(e) => set("campaignType", e.target.value)} className={selectClassName}>
            {CAMPAIGN_TYPES.map((type) => <option key={type} value={type}>{CAMPAIGN_TYPE_LABELS[type]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="edit-priority" className="mb-1 block text-xs font-medium">Priority *</label>
          <select id="edit-priority" value={values.priority} onChange={(e) => set("priority", e.target.value)} className={selectClassName}>
            {CAMPAIGN_PRIORITIES.map((item) => <option key={item} value={item}>{CAMPAIGN_PRIORITY_LABELS[item]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="edit-timezone" className="mb-1 block text-xs font-medium">Timezone</label>
          <Input id="edit-timezone" value={values.timezone} onChange={(e) => set("timezone", e.target.value)} placeholder={DEFAULT_TIMEZONE} />
        </div>
        <div>
          <label htmlFor="edit-start" className="mb-1 block text-xs font-medium">Start date</label>
          <Input id="edit-start" type="date" value={values.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </div>
        <div>
          <label htmlFor="edit-end" className="mb-1 block text-xs font-medium">End date</label>
          <Input id="edit-end" type="date" value={values.endDate} onChange={(e) => set("endDate", e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="edit-objective" className="mb-1 block text-xs font-medium">Objective</label>
          <textarea
            id="edit-objective"
            value={values.objective}
            onChange={(e) => set("objective", e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="edit-description" className="mb-1 block text-xs font-medium">Description</label>
          <textarea
            id="edit-description"
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="accent" disabled={busy}>
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Save changes
        </Button>
        <Button asChild variant="ghost">
          <Link href={`/campaigns/${campaign.id}`}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
