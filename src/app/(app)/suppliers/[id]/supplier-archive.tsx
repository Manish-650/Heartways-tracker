"use client";
import { useTransition } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui";
import { setSupplierArchived } from "../actions";

export function SupplierArchive({ id, archived }: { id: string; archived: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      disabled={pending}
      onClick={() => {
        if (archived || confirm("Archive this supplier? Purchase history is kept.")) {
          start(() => setSupplierArchived(id, !archived));
        }
      }}
    >
      {archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
      {archived ? "Restore" : "Archive"}
    </Button>
  );
}
