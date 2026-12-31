import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordAudit } from "@/lib/audit/log";
import { requirePermission } from "@/lib/auth/server-permission";
import { resolveTenantId } from "@/lib/tenants/current";
import { userActor } from "@/lib/identity/actor";
import { idempotent } from "@/lib/idempotency";

export const runtime = "nodejs";

export async function GET() {
  // The list carries every teammate's email and sender setup: administrators only.
  const auth = await requirePermission("manage_integrations");
  if ("error" in auth) return auth.error;
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const { data, error } = await sb
    .from("team_members")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("default_sender", { ascending: false })
    .order("full_name");

  if (error?.code === "42P01" || error?.code === "PGRST205") return NextResponse.json({ data: [], migration_pending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data: data ?? [] });
}

async function postHandler(req: Request) {
  const auth = await requirePermission("manage_integrations");
  if ("error" in auth) return auth.error;

  const sb = supabaseAdmin();
  const body = await req.json().catch(() => ({})) as {
    full_name: string;
    title?: string;
    email: string;
    phone?: string;
    bio?: string;
    signature?: string;
    default_sender?: boolean;
    active?: boolean;
  };

  if (!body.full_name || !body.email) {
    return NextResponse.json({ error: "full_name and email are required" }, { status: 400 });
  }

  // Enforce single default sender
  if (body.default_sender) {
    await sb.from("team_members").update({ default_sender: false } as never).eq("default_sender", true as never).eq("tenant_id", auth.user.tenant_id);
  }

  const { data, error } = await sb
    .from("team_members")
    .insert({
      tenant_id: auth.user.tenant_id,
      full_name: body.full_name,
      title: body.title ?? null,
      email: body.email,
      phone: body.phone ?? null,
      bio: body.bio ?? null,
      signature: body.signature ?? null,
      default_sender: body.default_sender ?? false,
      active: body.active ?? true,
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAudit({ actor: userActor(auth.user),
    entity_type: "team_member",
    entity_id: data.id,
    action: "team_member.created",
    metadata: { name: body.full_name, email: body.email },
  });

  return NextResponse.json({ data }, { status: 201 });
}

export const POST = idempotent("team-members.create", postHandler);
