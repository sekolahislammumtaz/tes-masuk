import { NextRequest, NextResponse } from "next/server";
import { queryAdminResults, requireAdminSession } from "@/lib/admin-session";
import { toResultsCsv } from "@/lib/csv";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const queryResult = queryAdminResults(request.nextUrl.searchParams);
  if (!queryResult.ok) {
    return queryResult.response;
  }

  const csv = toResultsCsv(queryResult.results);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="hasil-tes-mumtaz.csv"',
      "Cache-Control": "no-store",
    },
  });
}
