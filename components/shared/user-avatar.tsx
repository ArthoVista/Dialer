import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn, getInitials } from "@/lib/utils";

type AvatarSize = "sm" | "md" | "lg";

const sizeStyles: Record<AvatarSize, string> = {
  sm: "size-7",
  md: "size-8",
  lg: "size-10",
};

const fallbackSizeStyles: Record<AvatarSize, string> = {
  sm: "text-[10px]",
  md: "text-[11px]",
  lg: "text-xs",
};

interface UserAvatarProps {
  name: string;
  size?: AvatarSize;
  className?: string;
}

export function UserAvatar({ name, size = "md", className }: UserAvatarProps) {
  return (
    <Avatar className={cn(sizeStyles[size], "ring-1 ring-border", className)}>
      <AvatarFallback
        className={cn(
          "bg-[#e8eef7] font-semibold text-[#1d3a61]",
          fallbackSizeStyles[size],
        )}
      >
        {getInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
