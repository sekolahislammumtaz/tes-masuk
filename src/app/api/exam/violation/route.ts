import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { VIOLATION_TYPES } from "@/lib/constants";
import { recordStudentViolation } from "@/lib/exam-engine";
import {
  ensureExamReady,
  parseValidatedBody,
  readStudentSession,
  unauthorizedStudentResponse,
} from "@/lib/student-session";

const violationRequestSchema = z.object({
  type: z.enum(VIOLATION_TYPES, { message: "Jenis pelanggaran tidak valid." }),
  detail: z.string().trim().max(500).optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  ensureExamReady();

  const session = readStudentSession(request);
  if (!session) {
    return unauthorizedStudentResponse();
  }

  const parsed = await parseValidatedBody(request, violationRequestSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const result = recordStudentViolation({
    sessionId: session.sessionId,
    sessionSecret: session.sessionSecret,
    type: parsed.data.type,
    detail: parsed.data.detail,
  });

  if (!result.ok) {
    if (result.code === "UNAUTHORIZED") {
      return unauthorizedStudentResponse();
    }
    return NextResponse.json(
      {
        ok: false,
        code: "SUBMITTED",
        message: "Ujian sudah dikumpulkan.",
      },
      { status: 409 }
    );
  }

  return NextResponse.json({
    ok: true,
    violationCount: result.violationCount,
    lockedUntil: result.lockedUntil,
    violationsPerLock: result.violationsPerLock,
    debounced: result.debounced,
  });
}
