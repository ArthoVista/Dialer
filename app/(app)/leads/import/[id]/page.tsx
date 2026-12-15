import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ImportReportCard } from "@/components/leads/import-report";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { getImportDetail } from "@/lib/services/leads/imports";

export const metadata: Metadata = { title: "Import report" };

export default async function ImportReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireUser();

  if (!can(actor.role, "leads.import")) redirect("/leads");

  const { id } = await params;
  let detail;

  try {
    detail = await getImportDetail(actor, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
          <Link href="/leads/import"><ArrowLeft aria-hidden="true" />All imports</Link>
        </Button>
        <PageHeader title="Import report" description={detail.report.fileName} />
      </div>
      <Panel title="Report" description="Counts and problem rows from the stored import job.">
        <div className="px-5 py-4">
          <ImportReportCard report={detail.report} />
        </div>
      </Panel>
    </div>
  );
}
