import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-session";
import { ADMIN_COOKIE_NAME, getCookieOptions } from "@/lib/auth";

export async function POST(): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE_NAME, "", getCookieOptions(0));
  return response;
}
