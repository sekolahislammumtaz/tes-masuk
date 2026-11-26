import { NextRequest, NextResponse } from "next/server";
import { queryAdminResults, requireAdminSession } from "@/lib/admin-session";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const queryResult = queryAdminResults(request.nextUrl.searchParams);
  if (!queryResult.ok) {
    return queryResult.response;
  }

  return NextResponse.json({
    ok: true,
    results: queryResult.results,
  });
}
