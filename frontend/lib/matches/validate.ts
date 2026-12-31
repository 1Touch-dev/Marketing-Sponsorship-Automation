/** A match date is a real calendar date (YYYY-MM-DD, or a full ISO time). Anything else is refused before it reaches the database. */
export function validMatchDate(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return false;
  return !Number.isNaN(new Date(value).getTime());
}
export const MATCH_DATE_MESSAGE = "The match date is not a valid date. Use the format YYYY-MM-DD.";
