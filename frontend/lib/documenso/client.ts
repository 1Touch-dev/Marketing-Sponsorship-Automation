import { Documenso } from "@documenso/sdk-typescript";

/**
 * E-signature via Documenso's hosted API (Task 11). Chosen over
 * self-hosting after research 2026-09-17 — API access requires the Teams
 * tier ($40/mo) or above, official TypeScript SDK, standard advanced
 * e-signature (not ICP-Brasil qualified, which appears to be a
 * self-host-only capability and isn't required for private-consent
 * commercial contracts under Brazilian law).
 *
 * Silently unusable (clear thrown error, not a crash) until
 * DOCUMENSO_API_KEY is configured — same pattern as Slack/Langfuse
 * elsewhere in this codebase.
 */
function getClient(): Documenso {
  const apiKey = process.env.DOCUMENSO_API_KEY;
  if (!apiKey) {
    throw new Error("DOCUMENSO_API_KEY not configured — sign up at app.documenso.com (Teams tier or above for API access) and add the key to .env.local.");
  }
  return new Documenso({ apiKey });
}

export interface SendForSignatureArgs {
  title: string;
  pdfFileName: string;
  pdfBuffer: Buffer;
  signerEmail: string;
  signerName: string;
  message?: string;
}

export interface SendForSignatureResult {
  envelopeId: string;
  signingUrl: string;
}

/**
 * Creates a single-file, single-signer envelope and immediately sends it
 * (distribute) — no draft step, matching the "Send for Signature" button's
 * one-click UX. The signature field is placed at a fixed bottom-right spot
 * on the last page (positions are percentage-of-page per Documenso's API,
 * not pixels) — a reasonable default since this app doesn't have a visual
 * field-placement UI; the signer can still review the whole document
 * before signing regardless of exact field placement.
 */
export async function sendForSignature(args: SendForSignatureArgs): Promise<SendForSignatureResult> {
  const documenso = getClient();

  const created = await documenso.envelopes.create({
    payload: {
      title: args.title,
      type: "DOCUMENT",
      recipients: [
        {
          email: args.signerEmail,
          name: args.signerName,
          role: "SIGNER",
          fields: [
            {
              type: "SIGNATURE",
              page: 1,
              positionX: 65,
              positionY: 88,
              width: 25,
              height: 8,
            },
          ],
        },
      ],
      meta: {
        subject: args.title,
        message: args.message ?? "Por favor, revise e assine o contrato de patrocínio em anexo.",
        distributionMethod: "EMAIL",
        language: "pt-BR",
      },
    },
    files: [{ fileName: args.pdfFileName, content: args.pdfBuffer }],
  });

  const distributed = await documenso.envelopes.distribute({ envelopeId: created.id });
  const signingUrl = distributed.recipients[0]?.signingUrl ?? "";

  return { envelopeId: created.id, signingUrl };
}

/** One recipient's own progress, as the provider reports it. */
export interface EnvelopeRecipient {
  id: number;
  email: string;
  name: string;
  role: string;
  readStatus: string;
  signingStatus: string;
  sendStatus: string;
  signedAt: string | null;
  signingOrder: number | null;
  rejectionReason: string | null;
}

export interface EnvelopeStatus {
  status: "DRAFT" | "PENDING" | "COMPLETED" | "REJECTED" | "CANCELLED";
  completedAt: string | null;
  recipients: EnvelopeRecipient[];
}

export async function getEnvelopeStatus(envelopeId: string): Promise<EnvelopeStatus> {
  const documenso = getClient();
  const envelope = await documenso.envelopes.get({ envelopeId });
  return {
    status: envelope.status,
    completedAt: envelope.completedAt,
    recipients: (envelope.recipients ?? []).map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role,
      readStatus: r.readStatus,
      signingStatus: r.signingStatus,
      sendStatus: r.sendStatus,
      signedAt: r.signedAt,
      signingOrder: r.signingOrder,
      rejectionReason: r.rejectionReason,
    })),
  };
}

/** Downloads the final signed PDF (with signatures + audit trail burned in). */
export async function downloadSignedPdf(envelopeId: string): Promise<Buffer> {
  const documenso = getClient();
  const envelope = await documenso.envelopes.get({ envelopeId });
  const itemId = envelope.envelopeItems[0]?.id;
  if (!itemId) throw new Error(`Envelope ${envelopeId} has no document items`);

  // The SDK reads this answer as JSON, but the provider returns the PDF itself (Content-Type application/pdf), which made
  // every download fail with "Unexpected Status or Content-Type". So the file is fetched directly.
  return fetchSignedPdfBytes(itemId);
}

/** The provider's API address (override with DOCUMENSO_BASE_URL for a self-hosted install). */
export function documensoApiBase(env: NodeJS.ProcessEnv = process.env): string {
  return (env.DOCUMENSO_BASE_URL?.trim() || "https://app.documenso.com/api/v2").replace(/\/+$/, "");
}

async function fetchSignedPdfBytes(itemId: string, doFetch: typeof fetch = fetch): Promise<Buffer> {
  const apiKey = process.env.DOCUMENSO_API_KEY;
  if (!apiKey) throw new Error("DOCUMENSO_API_KEY not configured");
  const res = await doFetch(`${documensoApiBase()}/envelope/item/${encodeURIComponent(itemId)}/download?version=signed`, {
    headers: { Authorization: apiKey, Accept: "application/pdf, application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Failed to fetch signed document: ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const json = (await res.json()) as { downloadUrl?: string; url?: string } | string;
    const url = typeof json === "string" ? json : json.downloadUrl ?? json.url;
    if (!url) throw new Error("The provider answered with JSON but no download address");
    const file = await doFetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!file.ok) throw new Error(`Failed to fetch signed document: ${file.status}`);
    return Buffer.from(await file.arrayBuffer());
  }
  return Buffer.from(await res.arrayBuffer());
}
