import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { examSessions } from "@/db/schema";
import {
  invalidIdResponse,
  parsePositiveIntId,
  requireAdminSession,
} from "@/lib/admin-session";
import { resetSessionDeviceLock, submitStudentExam } from "@/lib/exam-engine";
import { parseValidatedBody } from "@/lib/student-session";

const sessionActionSchema = z.object({
  action: z.enum(["RESET_LOCK", "FORCE_SUBMIT"], {
    message: "Aksi sesi tidak dikenal.",
  }),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await context.params;
  const sessionId = parsePositiveIntId(rawId);
  if (sessionId === null) {
    return invalidIdResponse("ID sesi");
  }

  const parsed = await parseValidatedBody(request, sessionActionSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const db = getDb();
  const session = db
    .select({ id: examSessions.id, status: examSessions.status })
    .from(examSessions)
    .where(eq(examSessions.id, sessionId))
    .get();

  if (!session) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Sesi ujian tidak ditemukan." },
      { status: 404 }
    );
  }

  if (parsed.data.action === "RESET_LOCK") {
    if (session.status === "SUBMITTED") {
      return NextResponse.json(
        {
          ok: false,
          code: "ALREADY_SUBMITTED",
          message: "Ujian peserta sudah selesai dikumpulkan.",
        },
        { status: 409 }
      );
    }

    resetSessionDeviceLock(sessionId);
    return NextResponse.json({
      ok: true,
      action: "RESET_LOCK",
      sessionId,
    });
  }

  const submitResult = submitStudentExam({
    sessionId,
    forceByAdmin: true,
  });
  if (!submitResult.ok) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Sesi ujian tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    action: "FORCE_SUBMIT",
    sessionId,
    result: submitResult,
  });
}
