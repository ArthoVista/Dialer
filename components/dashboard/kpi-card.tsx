import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  PhoneCall,
  PhoneIncoming,
  Users,
} from "lucide-react";

import type { KpiIconName, KpiMetric } from "@/types/dashboard";
import { cn } from "@/lib/utils";

const kpiIcons: Record<KpiIconName, typeof Users> = {
  leads: Users,
  calls: PhoneCall,
  connected: PhoneIncoming,
  followups: CalendarClock,
};

export function KpiCard({ metric }: { metric: KpiMetric }) {
  const Icon = kpiIcons[metric.icon];
  const warning = metric.tone === "warning";
  const TrendIcon =
    metric.direction === "up"
      ? ArrowUpRight
      : metric.direction === "down"
        ? ArrowDownRight
        : null;

  return (
    <div className="bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted-foreground">
          {metric.label}
        </p>
        <span
          aria-hidden="true"
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-md",
            warning
              ? "bg-warning/10 text-warning"
              : "bg-accent/[0.08] text-accent",
          )}
        >
          <Icon className="size-4" strokeWidth={1.9} />
        </span>
      </div>
      <p className="text-numeric mt-2 text-[28px] leading-9 font-semibold tracking-[-0.02em] text-foreground">
        {metric.value}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        {warning ? (
          <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
        ) : TrendIcon ? (
          <TrendIcon
            aria-hidden="true"
            className={cn(
              "size-3.5",
              metric.direction === "up" ? "text-success" : "text-destructive",
            )}
          />
        ) : null}
        <span
          className={cn(
            "font-medium",
            warning
              ? "text-warning"
              : metric.direction === "up"
                ? "text-success"
                : metric.direction === "down"
                  ? "text-destructive"
                  : "text-muted-foreground",
          )}
        >
          {metric.change}
        </span>
        <span>{metric.changeLabel}</span>
      </div>
    </div>
  );
}

export function KpiStrip({ metrics }: { metrics: KpiMetric[] }) {
  return (
    <section
      aria-label="Key metrics"
      className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border shadow-panel sm:grid-cols-2 xl:grid-cols-4"
    >
      {metrics.map((metric) => (
        <KpiCard key={metric.id} metric={metric} />
      ))}
    </section>
  );
}
