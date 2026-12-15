import { cn } from "@/lib/utils";

type StatusTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral"
  | "accent";

const toneStyles: Record<StatusTone, { badge: string; dot: string }> = {
  success: {
    badge: "border-success/20 bg-success/10 text-success",
    dot: "bg-success",
  },
  warning: {
    badge: "border-warning/25 bg-warning/10 text-warning",
    dot: "bg-warning",
  },
  danger: {
    badge: "border-destructive/20 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
  },
  info: {
    badge: "border-info/20 bg-info/10 text-info",
    dot: "bg-info",
  },
  neutral: {
    badge: "border-border bg-muted text-muted-foreground",
    dot: "bg-slate-400",
  },
  accent: {
    badge: "border-accent/20 bg-accent/10 text-accent",
    dot: "bg-accent",
  },
};

interface StatusBadgeProps {
  tone: StatusTone;
  children: React.ReactNode;
  showDot?: boolean;
  className?: string;
}

export function StatusBadge({
  tone,
  children,
  showDot = true,
  className,
}: StatusBadgeProps) {
  const styles = toneStyles[tone];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        styles.badge,
        className,
      )}
    >
      {showDot ? (
        <span
          aria-hidden="true"
          className={cn("size-1.5 rounded-full", styles.dot)}
        />
      ) : null}
      {children}
    </span>
  );
}

export type { StatusTone };
