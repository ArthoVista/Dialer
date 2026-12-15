"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { CallingActivityPoint } from "@/types/dashboard";

const series = [{ key: "total", label: "Total calls", color: "#2563eb" }] as const;

interface TooltipEntry {
  dataKey?: string | number;
  value?: number | string;
}

function ActivityTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ReadonlyArray<TooltipEntry>;
  label?: string | number;
}) {
  if (!active || !payload?.length) {
    return null;
  }

  return (
    <div className="min-w-[150px] rounded-lg border border-border bg-surface px-3 py-2.5 shadow-overlay">
      <p className="mb-1.5 text-xs font-semibold text-foreground">{label}</p>
      <div className="space-y-1">
        {series.map((item) => {
          const entry = payload.find((point) => point.dataKey === item.key);
          if (!entry) return null;

          return (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 text-xs"
            >
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                {item.label}
              </span>
              <span className="text-numeric font-medium text-foreground">
                {entry.value}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CallingActivityChart({
  data,
}: {
  data: CallingActivityPoint[];
}) {
  return (
    <div
      role="img"
      aria-label="Daily calls over the last 14 days, from persisted call records."
      className="h-full min-h-[264px] w-full px-3 py-4 sm:px-4"
    >
      <ResponsiveContainer
        width="100%"
        height="100%"
        initialDimension={{ width: 720, height: 244 }}
      >
        <ComposedChart
          data={data}
          margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
        >
          <CartesianGrid
            vertical={false}
            stroke="#e9eef4"
            strokeDasharray="3 4"
          />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#5d6b80" }}
            minTickGap={24}
            dy={6}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#5d6b80" }}
            width={42}
          />
          <Tooltip
            content={<ActivityTooltip />}
            cursor={{ fill: "rgba(18, 53, 91, 0.04)" }}
          />
          <Bar
            dataKey="total"
            name="Total calls"
            fill="#2563eb"
            radius={[2, 2, 0, 0]}
            barSize={12}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CallingActivityLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {series.map((item) => (
        <li
          key={item.key}
          className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"
        >
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
