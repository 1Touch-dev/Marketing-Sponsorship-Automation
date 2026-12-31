import { supabaseAdmin } from "@/lib/supabase/server";
import { resolveTenantId } from "@/lib/tenants/current";
import { PageHeader } from "@/components/shared/page-header";
import UsersManager from "./users-manager";
import { listAuthEmailsLower } from "@/lib/auth/password-links";
import type { PlatformUser } from "@/lib/auth/roles";
import { getCurrentPlatformUser } from "@/lib/auth/server-permission";
import { can } from "@/lib/auth/roles";
import { EmptyState } from "@/components/shared/empty-state";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const viewer = await getCurrentPlatformUser();
  if (!viewer || !can(viewer.role, "manage_users")) {
    return (
      <div className="p-6">
        <PageHeader title="Login accounts" description="Restricted" />
        <EmptyState title="You do not have access to this page" description="Ask an administrator if you need it." />
      </div>
    );
  }
  const sb = supabaseAdmin();
  const tenantId = await resolveTenantId();
  const { data: users, error: usersError } = await sb
    .from("platform_users" as "companies")
    .select("*")
    .eq("tenant_id" as "id", tenantId)
    .order("created_at" as "id", { ascending: true });

  let authEmails = new Set<string>();
  try {
    authEmails = await listAuthEmailsLower();
  } catch {
    /* enrichment best-effort */
  }

  const enriched: PlatformUser[] = ((usersError ? [] : users ?? []) as unknown as PlatformUser[]).map(
    (u) => ({
      ...u,
      has_auth_user: authEmails.has((u.email ?? "").toLowerCase()),
    }),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Login accounts"
        description="Who can sign in, and what they are allowed to do"
      />

      {/* Roles reference card */}
      <div className="rounded-xl border bg-muted/30 p-4">
        <h2 className="text-sm font-semibold mb-3">Role Permissions</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <caption className="text-left text-sm font-medium pb-2 sr-only">Role permissions</caption>
            <thead>
              <tr className="border-b text-muted-foreground">
                <th scope="col" className="text-left py-1.5 pr-4 font-medium w-48">Permission</th>
                <th scope="col" className="text-center py-1.5 px-3 font-medium">Admin</th>
                <th scope="col" className="text-center py-1.5 px-3 font-medium">Sales Rep</th>
                <th scope="col" className="text-center py-1.5 px-3 font-medium">Approver</th>
                <th scope="col" className="text-center py-1.5 px-3 font-medium">Viewer</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {PERMISSION_ROWS.map((row) => (
                <tr key={row.label} className="hover:bg-muted/20">
                  <td className="py-1.5 pr-4 text-muted-foreground">{row.label}</td>
                  {(["admin", "sales_rep", "approver", "viewer"] as const).map((role) => (
                    <td key={role} className="text-center py-1.5 px-3">
                      {row.roles.includes(role) ? (
                        <span className="text-green-600 font-bold">✓</span>
                      ) : (
                        <span className="text-muted-foreground/40">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <UsersManager
        initialUsers={enriched}
        loadError={usersError?.message ?? null}
      />
    </div>
  );
}

const PERMISSION_ROWS = [
  { label: "View dashboard & proposals",    roles: ["admin", "sales_rep", "approver", "viewer"] },
  { label: "Add & edit companies",          roles: ["admin", "sales_rep"] },
  { label: "Run AI intelligence",           roles: ["admin", "sales_rep"] },
  { label: "Create campaigns",              roles: ["admin", "sales_rep"] },
  { label: "Generate proposals",            roles: ["admin", "sales_rep"] },
  { label: "Edit proposal content (CMS)",   roles: ["admin", "sales_rep"] },
  { label: "Submit proposal for review",    roles: ["admin", "sales_rep"] },
  { label: "Approve or reject proposals",   roles: ["admin", "approver"] },
  { label: "Send proposal to prospect",     roles: ["admin", "approver"] },
  { label: "Generate AI images & mockups",  roles: ["admin", "sales_rep"] },
  { label: "Manage Pipedrive sync",         roles: ["admin"] },
  { label: "Invite & manage users",         roles: ["admin"] },
];
