type Sb = any;

/**
 * Records an open from the tracking pixel. The first open time is kept on any status, but the status itself only
 * moves from sent to opened: a reply (or a bounce) recorded before the pixel loaded must not be overwritten.
 */
export async function recordEmailOpened(sb: Sb, tenantId: string, emailId: string, now: Date = new Date()): Promise<void> {
  const at = now.toISOString();
  await sb
    .from("emails")
    .update({ opened_at: at })
    .eq("id", emailId)
    .eq("tenant_id", tenantId)
    .is("opened_at", null);
  await sb
    .from("emails")
    .update({ status: "opened" })
    .eq("id", emailId)
    .eq("tenant_id", tenantId)
    .eq("status", "sent");
}
