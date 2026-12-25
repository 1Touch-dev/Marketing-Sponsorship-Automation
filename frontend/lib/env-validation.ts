/**
 * Runtime environment validation.
 * Call validateEnv() on startup to catch misconfiguration early.
 */

type EnvStatus = {
  key: string;
  status: "ok" | "missing" | "invalid";
  required: boolean;
  message?: string;
};

export function validateEnv(): { valid: boolean; statuses: EnvStatus[]; summary: string } {
  const checks: Array<{ key: string; required: boolean; validate?: (v: string) => boolean; hint?: string }> = [
    { key: "NEXT_PUBLIC_SUPABASE_URL", required: true, validate: v => v.startsWith("https://") },
    { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", required: true, validate: v => v.length > 20 },
    { key: "SUPABASE_SERVICE_ROLE_KEY", required: true, validate: v => v.length > 20 },
    { key: "SUPABASE_DB_PASSWORD", required: false },
    { key: "AWS_REGION", required: false, validate: v => /^[a-z]+-[a-z]+-\d+$/.test(v) },
    { key: "AWS_ACCESS_KEY_ID", required: false, validate: v => v.startsWith("AKIA") || v.startsWith("ASIA") },
    { key: "AWS_SECRET_ACCESS_KEY", required: false, validate: v => v.length > 20 },
    { key: "BEDROCK_MODEL_ID", required: false },
    { key: "OPENAI_API_KEY", required: false, validate: v => v.startsWith("sk-") },
    { key: "APIFY_API_TOKEN", required: false, validate: v => v.startsWith("apify_api_"), hint: "Get from apify.com/account/integrations" },
    { key: "SERPAPI_KEY", required: false, hint: "Deprecated — Apify is now used instead of SerpAPI" },
    { key: "PIPEDRIVE_API_KEY", required: false },
    { key: "INTERNAL_APP_URL", required: false, hint: "Where the server calls itself. Empty = http://127.0.0.1:3000. Never the public domain." },
    { key: "MAIL_PROVIDER", required: false, hint: "Set to ses to send newsletters, portal links, and outreach Send through Amazon SES. Empty = those sends refuse to run." },
    { key: "MAIL_REPLY_TO", required: false, hint: "A real mailbox the club reads; replies to newsletters go here." },
    { key: "MS_GRAPH_TENANT_ID", required: false, hint: "Azure AD tenant for reading patrocinios@ via Microsoft Graph (Phase B reply sync)." },
    { key: "MS_GRAPH_CLIENT_ID", required: false, hint: "App registration client id (Mail.Read application permission)." },
    { key: "MS_GRAPH_CLIENT_SECRET", required: false, hint: "App client secret — set on the server only, never commit." },
    { key: "MS_GRAPH_MAILBOX", required: false, hint: "Default patrocinios@coritiba.com.br" },
    { key: "INTEREST_NOTIFY_EMAIL", required: false, hint: "Who gets the interest-form alert. Default patrocinios@coritiba.com.br" },
    { key: "TWENTY_API_KEY", required: false, hint: "Optional second CRM. Empty means Coxa does not push to Twenty." },
    { key: "TWENTY_BASE_URL", required: false, hint: "Twenty origin, default http://localhost:3200" },
    { key: "NEXTAUTH_SECRET", required: false },
    { key: "INTERNAL_API_SECRET", required: false, validate: v => v.length >= 16, hint: "Required in production for /api/internal/* routes" },
  ];

  const statuses: EnvStatus[] = checks.map(({ key, required, validate, hint }) => {
    const value = process.env[key];
    if (!value || value.trim() === "") {
      return { key, required, status: required ? "missing" : "missing", message: hint ?? (required ? "REQUIRED — set this now" : "Optional — not configured") };
    }
    if (validate && !validate(value)) {
      return { key, required, status: "invalid" as const, message: "Value present but may be invalid" };
    }
    return { key, required, status: "ok" as const };
  });

  const missing = statuses.filter(s => s.required && s.status === "missing");
  const invalid = statuses.filter(s => s.status === "invalid");

  const valid = missing.length === 0;
  const summary = valid
    ? `✅ All required env vars present (${invalid.length > 0 ? `${invalid.length} potentially invalid` : "all valid"})`
    : `❌ Missing required env vars: ${missing.map(s => s.key).join(", ")}`;

  if (!valid) {
    console.error("[ENV VALIDATION]", summary);
  }

  return { valid, statuses, summary };
}

export function getEnvSummary() {
  const { statuses } = validateEnv();
  return statuses.map(s => ({
    key: s.key,
    configured: s.status === "ok",
    required: s.required,
    status: s.status,
  }));
}
