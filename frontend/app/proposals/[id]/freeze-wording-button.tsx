"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { RoleGate } from "@/components/auth/role-gate";

interface FreezeWordingButtonProps {
  proposalId: string;
  size?: "sm" | "default";
  variant?: "default" | "outline" | "secondary";
  label?: string;
  fallbackText?: string;
  fallbackClassName?: string;
  className?: string;
}

export function FreezeWordingButton({
  proposalId,
  size = "sm",
  variant = "default",
  label = "Freeze approved wording",
  fallbackText,
  fallbackClassName = "text-xs text-amber-800 dark:text-amber-300",
  className,
}: FreezeWordingButtonProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function handleFreeze() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/freeze`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        revision_number?: number;
      };
      if (!res.ok) throw new Error(json.error ?? `Freeze failed (${res.status})`);
      toast({
        variant: "success",
        title: "Approved wording frozen",
        description: json.revision_number
          ? `Version ${json.revision_number} is now ready to share with sponsors.`
          : "Landing page is now ready to share with sponsors.",
      });
      router.refresh();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Could not freeze wording",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleGate
      permission="approve_proposal"
      fallback={
        fallbackText ? (
          <span className={fallbackClassName}>{fallbackText}</span>
        ) : null
      }
    >
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={handleFreeze}
        disabled={busy}
        className={className ?? "gap-1.5"}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
        {busy ? "Freezing…" : label}
      </Button>
    </RoleGate>
  );
}
