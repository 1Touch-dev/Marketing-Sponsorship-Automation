import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { renderUrlToPdf } from "@/lib/proposals/pdf-export";
import { withViewToken } from "@/lib/proposals/temporary-share";
import { isExpired } from "@/lib/proposals/expiry";
import { gateCookieName, signGateToken } from "@/lib/proposals/access-gate";
import { userActor } from "@/lib/identity/actor";
import { frozenGateFailure, loadFrozenRevisions, withFrozen } from "@/lib/proposals/frozen";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * GET /api/proposals/[id]/export-pdf
 * Branded, server-generated PDF of the public proposal share page (Task 7)
 * — distinct from the client-side window.print() on the share page itself,
 * this renders headlessly on the server and streams a real PDF file back,
 * so it works as an email attachment / offline recap, not just an
 * interactive print dialog.
 */
export async function GET(req: Request, ctx: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const { data: proposal } = await sb
    .from("proposals")
    .select("id, title, status, approved_revision_id, share_token, access_gate_enabled, expires_at")
    .eq("id", ctx.params.id)
    .eq("tenant_id", auth.user.tenant_id)
    .maybeSingle();

  if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

  const frozenRevisions = await loadFrozenRevisions(sb, auth.user.tenant_id, [
    proposal as { id: string; approved_revision_id?: string | null },
  ]);
  const frozen = frozenRevisions.get(proposal.id);
  const gateErr = frozenGateFailure(
    proposal as { status?: unknown; approved_revision_id?: string | null },
    frozen,
    "exporting the branded PDF",
  );
  if (gateErr) {
    return NextResponse.json(gateErr, { status: 409 });
  }

  if (isExpired((proposal as { expires_at?: string | null }).expires_at)) {
    return NextResponse.json({ error: "This proposal has expired. Clear or move its expiry date before exporting it." }, { status: 409 });
  }

  const port = process.env.PORT || 3000;
  // If an NDA/passcode gate (Task 6) is enabled on this proposal, the headless renderer cannot pass it interactively, so
  // the signed-in admin's export carries the gate cookie. A revoked public link stays revoked: without one, a link exists
  // only while the PDF is rendered (lib/proposals/temporary-share.ts).
  const gateEnabled = !!(proposal as { access_gate_enabled?: boolean }).access_gate_enabled;

  try {
    const pdf = await withViewToken(
      (proposal as { share_token?: string | null }).share_token,
      {
        set: async (token) => {
          const { error } = await sb.from("proposals").update({ share_token: token } as Record<string, unknown>).eq("id", proposal.id);
          if (error) throw new Error(error.message);
        },
        clear: async (token) => {
          await sb.from("proposals").update({ share_token: null } as Record<string, unknown>).eq("id", proposal.id).eq("share_token", token);
        },
      },
      async (token) => {
        const internalUrl = `http://localhost:${port}/proposals/view/${token}`;
        const cookies = gateEnabled ? [{ name: gateCookieName(token), value: signGateToken(token), url: internalUrl }] : undefined;
        return renderUrlToPdf(internalUrl, { cookies });
      },
    );

    await recordAudit({ actor: userActor(auth.user),
      entity_type: "proposal",
      entity_id: proposal.id,
      action: "proposal.pdf_exported",
    });

    const effectiveTitle = String(
      (withFrozen(proposal as Record<string, unknown>, frozen) as { title?: string }).title || proposal.title,
    );
    const filename = `${effectiveTitle.replace(/[^a-z0-9]+/gi, "-").slice(0, 80)}.pdf`;
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `PDF generation failed: ${message}` }, { status: 500 });
  }
}
