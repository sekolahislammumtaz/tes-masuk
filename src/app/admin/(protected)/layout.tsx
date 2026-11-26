import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import AdminShell from "@/components/admin/AdminShell";
import { ensureAdminReady } from "@/lib/admin-session";
import { requireAdminFromCookies } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  ensureAdminReady();
  const admin = await requireAdminFromCookies();
  if (!admin) {
    redirect("/admin/login");
  }

  return <AdminShell username={admin.username}>{children}</AdminShell>;
}
