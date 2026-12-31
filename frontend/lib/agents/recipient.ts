/**
 * Who the outreach agent writes to. A contact the club already saved for the company comes first; only when there is none does it
 * fall back to a generic address at the company's website, which a person is then asked to approve.
 */
export type SavedContact = { email: string | null; full_name?: string | null };

export function chooseRecipient(
  found: { email?: string | null; name?: string | null },
  saved: SavedContact[],
  domain: string | null | undefined,
): { email: string; name: string | null; guessed: boolean } {
  if (found.email) return { email: found.email, name: found.name ?? null, guessed: false };
  const contact = saved.find((c) => c.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email));
  if (contact?.email) return { email: contact.email, name: contact.full_name ?? null, guessed: false };
  return { email: `contato@${domain || "empresa.com.br"}`, name: found.name ?? null, guessed: true };
}
