"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createSourceAction, updateSourceAction } from "@/lib/actions/lead-settings";
import { initialActionState } from "@/lib/actions/types";
import { formatDate } from "@/lib/format";

export interface SourceRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
  leadCount: number;
  createdAt: Date;
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="accent" disabled={pending}>
      {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      {label}
    </Button>
  );
}

function SourceDialog({
  source,
  open,
  onOpenChange,
}: {
  source?: SourceRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [state, action] = useActionState(
    source ? updateSourceAction : createSourceAction,
    initialActionState,
  );

  React.useEffect(() => {
    if (state.status === "success") {
      router.refresh();
      onOpenChange(false);
    }
  }, [state.status, router, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{source ? "Edit lead source" : "Add lead source"}</DialogTitle>
          <DialogDescription>
            Sources are configurable. Deactivate a referenced source instead of
            deleting it so existing leads keep their history.
          </DialogDescription>
        </DialogHeader>
        {state.status === "error" && state.message ? (
          <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {state.message}
          </p>
        ) : null}
        <form action={action} className="space-y-3">
          {source ? <input type="hidden" name="sourceId" value={source.id} /> : null}
          <div>
            <label htmlFor="source-name" className="mb-1 block text-xs font-medium">Name</label>
            <Input id="source-name" name="name" defaultValue={source?.name ?? ""} required />
            {state.fieldErrors?.name ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors.name}</p> : null}
          </div>
          <div>
            <label htmlFor="source-code" className="mb-1 block text-xs font-medium">Code</label>
            <Input id="source-code" name="code" defaultValue={source?.code ?? ""} required placeholder="WEBSITE" />
            {state.fieldErrors?.code ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors.code}</p> : null}
          </div>
          <div>
            <label htmlFor="source-description" className="mb-1 block text-xs font-medium">Description</label>
            <Input id="source-description" name="description" defaultValue={source?.description ?? ""} />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="isActive" defaultChecked={source?.isActive ?? true} className="size-3.5 accent-[var(--accent)]" />
            Active for new leads and imports
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <SubmitButton label={source ? "Save source" : "Create source"} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SourceManager({ sources }: { sources: SourceRow[] }) {
  const [createOpen, setCreateOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<SourceRow | null>(null);

  return (
    <>
      <div className="flex justify-end border-b border-border/80 px-5 py-3">
        <Button type="button" variant="accent" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus aria-hidden="true" />Add source
        </Button>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <caption className="sr-only">Lead sources</caption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Source</TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Leads</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-12"><span className="sr-only">Edit</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sources.map((source) => (
              <TableRow key={source.id}>
                <TableCell className="font-medium">{source.name}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{source.code}</TableCell>
                <TableCell className="max-w-[260px] truncate text-muted-foreground">{source.description || "—"}</TableCell>
                <TableCell className="text-muted-foreground">{source.leadCount}</TableCell>
                <TableCell>
                  <span className={source.isActive ? "text-success" : "text-muted-foreground"}>
                    {source.isActive ? "Active" : "Inactive"}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(source.createdAt)}</TableCell>
                <TableCell>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${source.name}`} onClick={() => setEditing(source)}>
                    <Pencil aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <SourceDialog open={createOpen} onOpenChange={setCreateOpen} />
      <SourceDialog
        key={editing?.id ?? "none"}
        source={editing ?? undefined}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      />
    </>
  );
}
