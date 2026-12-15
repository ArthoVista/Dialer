import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS, type Role } from "@/lib/roles";

const roleVariants: Record<
  Role,
  "accent" | "info" | "warning" | "secondary"
> = {
  SUPER_ADMIN: "accent",
  ADMIN: "info",
  MANAGER: "warning",
  AGENT: "secondary",
};

export function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge variant={roleVariants[role]} className="font-medium">
      {ROLE_LABELS[role]}
    </Badge>
  );
}
