import { cn } from "@/lib/utils";

interface ModulePlaceholderProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  stage: string;
  className?: string;
}

export function ModulePlaceholder({
  icon: Icon,
  title,
  description,
  stage,
  className,
}: ModulePlaceholderProps) {
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-surface shadow-panel",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(37,99,235,0.055),transparent_62%)]"
      />
      <div className="relative flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="grid size-11 place-items-center rounded-lg border border-border bg-surface shadow-panel">
          <Icon className="size-5 text-accent" />
        </div>
        <h2 className="mt-4 text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-1.5 max-w-md text-[13px] leading-6 text-muted-foreground">
          {description}
        </p>
        <span className="mt-5 inline-flex items-center rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground">
          Planned for {stage}
        </span>
      </div>
    </section>
  );
}
