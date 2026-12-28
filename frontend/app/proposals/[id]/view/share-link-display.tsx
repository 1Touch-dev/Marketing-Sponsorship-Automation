"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { Link2, CheckCircle2, Lock } from "lucide-react";
import { FreezeWordingButton } from "../freeze-wording-button";

interface ShareLinkDisplayProps {
  proposalId: string;
  shareToken: string | null;
  sponsorReady?: boolean;
  needsFreeze?: boolean;
}

export function ShareLinkDisplay({
  proposalId,
  shareToken: initialToken,
  sponsorReady = false,
  needsFreeze = false,
}: ShareLinkDisplayProps) {
  const [token, setToken] = useState(initialToken);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    setToken(initialToken);
  }, [initialToken]);

  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const shareUrl = token ? `${origin}/proposals/view/${token}` : null;

  async function handleCreate() {
    if (!sponsorReady) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/proposals/${proposalId}/share`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setToken(json.share_token);
      await navigator.clipboard.writeText(json.share_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
      toast({ title: "Link criado e copiado!" });
    } catch (err) {
      toast({ title: "Erro", description: err instanceof Error ? err.message : "Erro", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  async function copyLink() {
    if (!sponsorReady || !shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
    toast({ title: "Link copiado!" });
  }

  if (!sponsorReady) {
    if (needsFreeze) {
      return (
        <FreezeWordingButton
          proposalId={proposalId}
          label="Congelar texto aprovado"
          fallbackText="Texto aprovado ainda não congelado"
          fallbackClassName="text-xs text-amber-300"
          className="gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950"
        />
      );
    }
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled
        title="Aprove a proposta antes de gerar ou copiar o link público"
        className="border-slate-700 bg-slate-800/60 text-slate-400 cursor-not-allowed"
      >
        <Lock className="h-3.5 w-3.5 mr-1.5" />
        Link público após aprovação
      </Button>
    );
  }

  if (!token) {
    return (
      <Button variant="outline" size="sm" onClick={handleCreate} disabled={loading}>
        <Link2 className="h-4 w-4 mr-1.5" />
        {loading ? "Criando..." : "Gerar link público"}
      </Button>
    );
  }

  return (
    <Button variant="outline" size="sm" onClick={copyLink}>
      {copied ? (
        <>
          <CheckCircle2 className="h-4 w-4 mr-1.5 text-green-500" />
          Copiado!
        </>
      ) : (
        <>
          <Link2 className="h-4 w-4 mr-1.5" />
          Copiar link
        </>
      )}
    </Button>
  );
}
