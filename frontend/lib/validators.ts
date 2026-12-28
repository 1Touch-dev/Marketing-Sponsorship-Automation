import { z } from "zod";

export const COMPANY_NAME_MAX = 200;
export const COMPANY_NOTES_MAX = 4000;

export function companyPayloadError(
  json: { error?: string; issues?: Array<{ path?: Array<string | number> }> },
  fallback = "Invalid payload",
): string {
  const paths = (json.issues ?? []).flatMap((i) => i.path ?? []);
  if (paths.includes("notes")) return `Notes must be at most ${COMPANY_NOTES_MAX} characters`;
  if (paths.includes("company_name")) return `Company name must be between 2 and ${COMPANY_NAME_MAX} characters`;
  if (json.error && json.error !== "Invalid payload") return json.error;
  return fallback;
}

export const companyCreateSchema = z.object({
  company_name: z.string().min(2).max(COMPANY_NAME_MAX),
  industry: z.string().max(120).optional().nullable(),
  website: z.string().url().optional().or(z.literal("")).nullable(),
  country: z.string().max(40).optional().nullable().default("BR"),
  notes: z.string().max(COMPANY_NOTES_MAX).optional().nullable(),
  status: z.enum(["competitor", "prospect", "active", "paused", "closed"]).default("prospect"),
  segment: z.enum(["local", "state", "national", "global"]).optional().default("local"),
  company_size: z.enum(["startup", "small", "medium", "large", "enterprise"]).optional().default("medium"),
  business_type: z.enum(["B2C", "B2B", "B2B2C"]).optional().default("B2C"),
  pipeline_stage: z.string().max(40).optional().nullable(),
  contact_name: z.string().max(200).optional().nullable(),
  contact_email: z.string().email().optional().or(z.literal("")).nullable(),
  contact_phone: z.string().max(50).optional().nullable(),
  /** Task 10 — structure. cnpj has 14 digits (punctuation allowed); a parent makes this a subsidiary, never a duplicate. */
  cnpj: z.string().max(30).optional().nullable(),
  parent_company_id: z.string().uuid().optional().nullable(),
  relationship_to_parent: z.enum(["subsidiary", "division", "operation", "brand", "branch"]).optional().nullable(),
  /** Set to create anyway after being told a likely duplicate exists. */
  confirm_distinct: z.boolean().optional(),
  /** Set to get back an existing company with the same name or domain instead of creating one. */
  skip_existing: z.boolean().optional(),
});
export type CompanyCreateInput = z.infer<typeof companyCreateSchema>;

export const campaignGenerateSchema = z.object({
  company_id: z.string().uuid(),
  objective: z.string().max(500).optional(),
  max_ideas: z.number().int().min(1).max(10).optional(),
});

export const proposalGenerateSchema = z.object({
  campaign_id: z.string().uuid(),
});

/**
 * Booking / meeting URL for proposals and per-user calendar defaults.
 * Empty/whitespace → null. Rejects javascript:/data: etc. — requires http(s).
 */
export const httpUrlOrNull = z.preprocess(
  (v) => {
    if (v === undefined) return undefined;
    if (v === null) return null;
    if (typeof v !== "string") return v;
    const t = v.trim();
    return t.length === 0 ? null : t;
  },
  z
    .union([
      z.null(),
      z
        .string()
        .refine((s) => /^https?:\/\//i.test(s), { message: "URL must start with http:// or https://" })
        .refine((s) => {
          try {
            const u = new URL(s);
            return u.protocol === "http:" || u.protocol === "https:";
          } catch {
            return false;
          }
        }, { message: "Invalid URL" }),
    ])
    .optional(),
);

export const proposalUpdateSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  content: z
    .object({
      title: z.string().optional(),
      executive_summary: z.string().optional(),
      campaign_rationale: z.string().optional(),
      sponsorship_value: z.string().optional(),
      activation_plan: z.string().optional(),
      deliverables: z.array(z.string()).optional(),
      investment_note: z.string().optional(),
      cta: z.string().optional(),
    })
    .passthrough()
    .optional(),
  edit_reason: z.string().max(300).optional(),
  ab_test_config: z.record(z.unknown()).nullable().optional(),
  meeting_link: httpUrlOrNull,
});

/** Body for PATCH /api/users/me — only calendar_url is accepted. */
export const userMeUpdateSchema = z.object({
  calendar_url: httpUrlOrNull,
});

export const approvalSchema = z.object({
  proposal_id: z.string().uuid(),
  decision: z.enum(["approve", "reject", "request_revision", "submit_review", "active_contract"]),
  comments: z.string().max(2000).optional(),
  status_reason: z.string().max(500).optional(),
});

export const emailGenerateSchema = z.object({
  proposal_id: z.string().uuid(),
  recipient: z.string().email(),
  contact_name: z.string().max(120).optional(),
  flow_type: z.enum(["intro", "follow_up", "negotiation", "barter"]).optional(),
  template_id: z.string().uuid().optional(),
  // Phase 2 — tone control per email flow (master_report.md 7.2). Only
  // applies to the AI-generation path; ignored when a template is used
  // (a saved template's own wording already fixes its tone).
  tone: z.enum(["warm", "formal", "urgent"]).optional(),
});

export const emailApproveSchema = z.object({
  email_id: z.string().uuid(),
  status_reason: z.string().max(500).optional(),
});
