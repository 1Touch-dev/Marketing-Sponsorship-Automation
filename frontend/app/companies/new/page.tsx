import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { CompanyForm } from "../company-form";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getCurrentPlatformUser } from "@/lib/auth/server-permission";
import { can } from "@/lib/auth/roles";
import { EmptyState } from "@/components/shared/empty-state";

export const dynamic = "force-dynamic";

export default async function NewCompanyPage() {
  const viewer = await getCurrentPlatformUser();
  if (!viewer || !can(viewer.role, "create_company")) {
    return (
      <div className="p-6">
        <PageHeader title="Add Company" description="Restricted" />
        <EmptyState title="You do not have access to this page" description="Ask an administrator if you need it." />
      </div>
    );
  }
  return (
    <>
      <PageHeader
        title="Add Company"
        description="Add a new sponsor or prospect to the platform"
        actions={
          <Link href="/companies">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="h-4 w-4" /> Back to Companies
            </Button>
          </Link>
        }
      />
      <div className="max-w-2xl">
        <Card>
          <CardContent className="pt-6">
            <CompanyForm />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
