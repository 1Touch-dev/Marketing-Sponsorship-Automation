import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordMessageEventSafe } from "@/lib/messaging/store";
import { externalActor } from "@/lib/identity/actor";
import { recordAudit } from "@/lib/audit/log";
import { logFingerprint } from "@/lib/identity/privacy";
import { recordEmailOpened } from "@/lib/emails/opened";

// 1x1 transparent GIF
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const sb = supabaseAdmin();

  const ua = req.headers.get("user-agent") ?? "";
  const isBot = /bot|crawler|spider|preview|fetch|curl/i.test(ua);

  if (!isBot) {
    const { data: email } = await sb
      .from("emails")
      .select("id, tenant_id")
      .eq("id", params.id)
      .maybeSingle();

    if (email) {
      const tenantId = (email as { tenant_id: string }).tenant_id;
      try {
        await recordAudit({
          actor: externalActor("email recipient", `email:${params.id}`),
          tenant_id: tenantId,
          action: "email.opened",
          entity_type: "email",
          entity_id: params.id,
          metadata: {
            user_agent: ua,
            ip_fingerprint: logFingerprint(req.headers.get("x-forwarded-for")?.split(",")[0]),
            timestamp: new Date().toISOString(),
          },
        });
      } catch {
        /* non-fatal */
      }

      await recordMessageEventSafe(sb, tenantId, params.id, {
        event_type: "opened",
        source: "platform",
        detail: { via: "open_pixel", user_agent: ua },
      });

      try {
        await recordEmailOpened(sb, tenantId, params.id);
      } catch {
        /* non-fatal */
      }
    }
  }

  return new NextResponse(PIXEL, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Pragma": "no-cache",
    },
  });
}
