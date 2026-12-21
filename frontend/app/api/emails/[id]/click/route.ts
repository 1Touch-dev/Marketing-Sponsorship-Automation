import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordMessageEventSafe } from "@/lib/messaging/store";
import { externalActor } from "@/lib/identity/actor";
import { recordAudit } from "@/lib/audit/log";
import { logFingerprint } from "@/lib/identity/privacy";
import { urlAllowedInEmail } from "@/lib/email/click-allowlist";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const { searchParams } = new URL(req.url);
  const targetUrl = searchParams.get("url");

  if (!targetUrl) {
    return NextResponse.redirect("/");
  }

  const sb = supabaseAdmin();
  const { data: email } = await sb
    .from("emails")
    .select("id, tenant_id, body_html, body_text")
    .eq("id", params.id)
    .maybeSingle();

  if (!email) {
    return NextResponse.json({ error: "Email not found" }, { status: 404 });
  }

  if (!urlAllowedInEmail(email, targetUrl)) {
    return NextResponse.json({ error: "URL is not in this email" }, { status: 400 });
  }

  const ua = req.headers.get("user-agent") ?? "";
  const isBot = /bot|crawler|spider|preview|fetch|curl/i.test(ua);
  const tenantId = (email as { tenant_id: string }).tenant_id;

  if (!isBot) {
    void recordAudit({
      actor: externalActor("email recipient", `email:${params.id}`),
      tenant_id: tenantId,
      action: "email.clicked",
      entity_type: "email",
      entity_id: params.id,
      metadata: {
        url: targetUrl,
        user_agent: ua,
        ip_fingerprint: logFingerprint(req.headers.get("x-forwarded-for")?.split(",")[0]),
        timestamp: new Date().toISOString(),
      },
    });

    void recordMessageEventSafe(sb, tenantId, params.id, {
      event_type: "clicked",
      source: "platform",
      detail: { via: "tracked_link", url: targetUrl },
    });

    await sb
      .from("emails")
      .update({ clicked_at: new Date().toISOString() })
      .eq("id", params.id)
      .eq("tenant_id", tenantId)
      .is("clicked_at", null);
  }

  return NextResponse.redirect(targetUrl);
}
