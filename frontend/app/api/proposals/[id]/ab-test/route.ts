import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/server-permission";
import { recordAudit } from "@/lib/audit/log";
import { userActor } from "@/lib/identity/actor";
import {
  normalizeAbConfigForSave,
  parseProposalAbConfig,
  type AbVariant,
  type ProposalAbTestConfig,
} from "@/lib/proposals/ab-test";

export const runtime = "nodejs";

const putSchema = z.object({
  element: z.enum(["hero_text", "cta_text", "package_layout"]),
  variant_a: z.string().min(1),
  variant_b: z.string().min(1),
});

const actionSchema = z.object({
  action: z.enum(["pick-winner", "archive", "reset"]),
  winner: z.enum(["A", "B"]).optional(),
});

async function loadProposal(
  sb: ReturnType<typeof supabaseAdmin>,
  tenantId: string,
  id: string,
) {
  const { data, error } = await sb
    .from("proposals")
    .select("id, tenant_id, ab_test_config")
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error || !data) return null;
  return data as { id: string; tenant_id: string; ab_test_config: unknown };
}

async function saveConfig(
  sb: ReturnType<typeof supabaseAdmin>,
  tenantId: string,
  id: string,
  config: ProposalAbTestConfig | null,
) {
  const { data, error } = await sb
    .from("proposals")
    .update({ ab_test_config: config, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .select("ab_test_config")
    .single();
  return { data, error };
}

/** PUT — create/update A/B config (restarts when texts/element change). */
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = putSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const row = await loadProposal(sb, auth.user.tenant_id, params.id);
  if (!row) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

  const prior = parseProposalAbConfig(row.ab_test_config);
  if (prior?.status === "winner_selected" || prior?.status === "archived") {
    return NextResponse.json(
      {
        error:
          prior.status === "winner_selected"
            ? "Winner already selected; reset the test before editing"
            : "Test is archived; reset before editing",
      },
      { status: 409 },
    );
  }
  const next = normalizeAbConfigForSave(parsed.data, prior);
  const { data, error } = await saveConfig(sb, auth.user.tenant_id, params.id, next);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "proposal",
    entity_id: params.id,
    action: "proposal.ab_test.upsert",
    metadata: { element: next.element, created_at: next.created_at, restarted: !prior || prior.created_at !== next.created_at },
  });

  return NextResponse.json({ data: data?.ab_test_config ?? next });
}

/** POST — pick-winner | archive | reset */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const row = await loadProposal(sb, auth.user.tenant_id, params.id);
  if (!row) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

  const prior = parseProposalAbConfig(row.ab_test_config);
  if (!prior) return NextResponse.json({ error: "No A/B test configured" }, { status: 400 });

  const now = new Date().toISOString();
  let next: ProposalAbTestConfig = { ...prior };

  if (parsed.data.action === "pick-winner") {
    if (prior.status === "archived") {
      return NextResponse.json({ error: "Cannot pick winner on an archived test" }, { status: 400 });
    }
    if (prior.status === "winner_selected" && prior.winner) {
      return NextResponse.json({ error: "Winner already selected; reset to change" }, { status: 409 });
    }
    const winner = parsed.data.winner as AbVariant | undefined;
    if (!winner) {
      return NextResponse.json({ error: "winner A or B required" }, { status: 400 });
    }
    next = {
      ...prior,
      status: "winner_selected",
      winner,
      winner_picked_at: now,
      archived_at: null,
    };
  } else if (parsed.data.action === "archive") {
    next = {
      ...prior,
      status: "archived",
      archived_at: now,
    };
  } else if (parsed.data.action === "reset") {
    next = {
      ...prior,
      status: "running",
      winner: null,
      winner_picked_at: null,
      archived_at: null,
      created_at: now,
    };
  }

  const { data, error } = await saveConfig(sb, auth.user.tenant_id, params.id, next);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "proposal",
    entity_id: params.id,
    action: `proposal.ab_test.${parsed.data.action.replace("-", "_")}`,
    metadata: { status: next.status, winner: next.winner ?? null },
  });

  return NextResponse.json({ data: data?.ab_test_config ?? next });
}

/** DELETE — remove A/B config */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePermission("edit_proposal");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const row = await loadProposal(sb, auth.user.tenant_id, params.id);
  if (!row) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });

  const { error } = await saveConfig(sb, auth.user.tenant_id, params.id, null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAudit({
    actor: userActor(auth.user),
    entity_type: "proposal",
    entity_id: params.id,
    action: "proposal.ab_test.delete",
    metadata: {},
  });

  return NextResponse.json({ ok: true });
}
