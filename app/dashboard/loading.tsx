import React from "react";
import { DashboardShell } from "@/app/components/dashboard/DashboardShell";
import { TableResultsSkeleton } from "@/app/components/common/Skeletons";

export default function DashboardLoading() {
  return (
    <DashboardShell>
      <TableResultsSkeleton rows={6} />
    </DashboardShell>
  );
}
