import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface SearchInputProps extends Omit<React.ComponentProps<"input">, "type"> {
  containerClassName?: string;
}

export function SearchInput({
  className,
  containerClassName,
  placeholder = "Search leads, calls, agents",
  ...props
}: SearchInputProps) {
  return (
    <div role="search" className={cn("relative", containerClassName)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label="Search"
        placeholder={placeholder}
        className={cn("pl-9", className)}
        {...props}
      />
    </div>
  );
}
