"use client";
import { useTransition } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui";
import { setClientArchived } from "../actions";

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      disabled={pending}
      onClick={() => {
        if (archived || confirm("Archive this client? Their orders and invoices are kept; they just stop appearing in lists.")) {
          start(() => setClientArchived(id, !archived));
        }
      }}
    >
      {archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
      {archived ? "Restore" : "Archive"}
    </Button>
  );
}
