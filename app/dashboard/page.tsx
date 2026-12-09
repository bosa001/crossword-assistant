import { redirect } from "next/navigation";

export default function DashboardIndexPage() {
  redirect("/dashboard/manage-dictionary");
}
