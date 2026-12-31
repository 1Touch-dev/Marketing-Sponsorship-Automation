"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { LayoutList, Layers } from "lucide-react";
import { ApprovalsCardView, type ApprovalItem } from "./approvals-card-view";

type Props = {
  items: ApprovalItem[];
  listView: ReactNode;
  campaignBulkHint?: boolean;
  totals?: Parameters<typeof ApprovalsCardView>[0]["totals"];
};

export function ApprovalsViewToggle({ items, listView, campaignBulkHint = false, totals }: Props) {
  const [mode, setMode] = useState<"list" | "cards">("cards");

  return (
    <>
      <div className="flex justify-end mb-4">
        <div className="inline-flex rounded-md border overflow-hidden">
          <Button
            variant={mode === "list" ? "default" : "ghost"}
            size="sm"
            className="rounded-none"
            onClick={() => setMode("list")}
          >
            <LayoutList className="h-4 w-4 mr-1.5" />
            List
          </Button>
          <Button
            variant={mode === "cards" ? "default" : "ghost"}
            size="sm"
            className="rounded-none"
            onClick={() => setMode("cards")}
          >
            <Layers className="h-4 w-4 mr-1.5" />
            Card View
          </Button>
        </div>
      </div>

      {mode === "cards" && campaignBulkHint && (
        <p className="mb-4 text-sm text-muted-foreground">
          To act on several campaigns at once, switch to List.
        </p>
      )}

      {mode === "list" ? listView : <ApprovalsCardView items={items} totals={totals} />}
    </>
  );
}
