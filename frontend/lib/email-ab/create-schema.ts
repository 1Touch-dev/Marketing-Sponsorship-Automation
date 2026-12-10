import { z } from "zod";
import { MAX_AUDIENCE } from "./audience";

/** POST /api/emails/ab-tests body. Lives here (not in the route file) so tests can import it. */
export const createSchema = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(["email", "campaign"]).optional(),
  campaign_a_id: z.string().uuid().nullable().optional(),
  campaign_b_id: z.string().uuid().nullable().optional(),
  subject_a: z.string().min(1),
  body_a: z.string().min(1),
  subject_b: z.string().min(1),
  body_b: z.string().min(1),
  percent_a: z.number().int().min(0).max(100).optional(),
  holdout_pct: z.number().int().min(0).max(100).optional(),
  company_ids: z.array(z.string().uuid()).max(2000).optional(),
  contact_ids: z.array(z.string().uuid()).max(5000).optional(),
  recipients: z
    .array(
      z.object({
        email: z.string().email(),
        contact_id: z.string().uuid().nullable().optional(),
        company_id: z.string().uuid().nullable().optional(),
        first_name: z.string().max(120).nullable().optional(),
      }),
    )
    .max(MAX_AUDIENCE)
    .optional(),
}).refine(
  (v) => (v.company_ids?.length ?? 0) + (v.contact_ids?.length ?? 0) + (v.recipients?.length ?? 0) > 0,
  { message: "Pick at least one company or contact, or paste recipients." },
);
