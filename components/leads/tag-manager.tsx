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
import { createTagAction, updateTagAction } from "@/lib/actions/lead-settings";
import { initialActionState } from "@/lib/actions/types";
import { formatDate } from "@/lib/format";

export interface TagRow {
  id: string;
  name: string;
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

function TagDialog({
  tag,
  open,
  onOpenChange,
}: {
  tag?: TagRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [state, action] = useActionState(
    tag ? updateTagAction : createTagAction,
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
          <DialogTitle>{tag ? "Edit tag" : "Add tag"}</DialogTitle>
          <DialogDescription>
            Tags are reusable labels. Deactivate one to stop new use; existing lead tags stay in history.
          </DialogDescription>
        </DialogHeader>
        {state.status === "error" && state.message ? (
          <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {state.message}
          </p>
        ) : null}
        <form action={action} className="space-y-3">
          {tag ? <input type="hidden" name="tagId" value={tag.id} /> : null}
          <div>
            <label htmlFor="tag-name" className="mb-1 block text-xs font-medium">Name</label>
            <Input id="tag-name" name="name" defaultValue={tag?.name ?? ""} required maxLength={60} />
            {state.fieldErrors?.name ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors.name}</p> : null}
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="isActive" defaultChecked={tag?.isActive ?? true} className="size-3.5 accent-[var(--accent)]" />
            Active for new tags
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <SubmitButton label={tag ? "Save tag" : "Create tag"} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TagManager({ tags }: { tags: TagRow[] }) {
  const [createOpen, setCreateOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<TagRow | null>(null);

  return (
    <>
      <div className="flex justify-end border-b border-border/80 px-5 py-3">
        <Button type="button" variant="accent" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus aria-hidden="true" />Add tag
        </Button>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <caption className="sr-only">Lead tags</caption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Tag</TableHead>
              <TableHead>Leads</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="w-12"><span className="sr-only">Edit</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tags.map((tag) => (
              <TableRow key={tag.id}>
                <TableCell className="font-medium">{tag.name}</TableCell>
                <TableCell className="text-muted-foreground">{tag.leadCount}</TableCell>
                <TableCell>
                  <span className={tag.isActive ? "text-success" : "text-muted-foreground"}>
                    {tag.isActive ? "Active" : "Inactive"}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(tag.createdAt)}</TableCell>
                <TableCell>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${tag.name}`} onClick={() => setEditing(tag)}>
                    <Pencil aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <TagDialog open={createOpen} onOpenChange={setCreateOpen} />
      <TagDialog
        key={editing?.id ?? "none"}
        tag={editing ?? undefined}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      />
    </>
  );
}
