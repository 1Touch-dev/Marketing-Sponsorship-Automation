"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { X } from "lucide-react";

export function HojeDismissWorkflow({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function dismiss(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/workflow-events/${eventId}/dismiss`, { method: "POST" });
      const j = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? `Failed (${res.status})`);
      toast({ title: "Failure dismissed" });
      router.refresh();
    } catch (err) {
      toast({
        title: "Could not dismiss",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive shrink-0"
      onClick={dismiss}
      disabled={busy}
      aria-label="Dismiss failed workflow"
    >
      <X className="h-3.5 w-3.5 mr-0.5" />
      {busy ? "…" : "Dismiss"}
    </Button>
  );
}
