/**
 * The row "Save version" writes to proposal_versions. That table has no title column (the live database refuses an
 * insert that names one), and it already holds a row for the proposal's current version (written when it was created or
 * last edited), so a manual save is stored as the next version number, the same way an edit is.
 */
export function manualSnapshotRow(
  proposal: { id: string; version: number; content: unknown; content_md: string | null },
  tenantId: string,
  reason: string,
) {
  return {
    tenant_id: tenantId,
    proposal_id: proposal.id,
    version: proposal.version + 1,
    content: proposal.content,
    content_md: proposal.content_md,
    edit_reason: reason,
  };
}
