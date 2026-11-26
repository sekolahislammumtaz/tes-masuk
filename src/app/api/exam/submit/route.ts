import { NextRequest, NextResponse } from "next/server";
import { submitStudentExam } from "@/lib/exam-engine";
import {
  clearStudentCookie,
  ensureExamReady,
  readStudentSession,
  unauthorizedStudentResponse,
} from "@/lib/student-session";

export async function POST(request: NextRequest): Promise<NextResponse> {
  ensureExamReady();

  const session = readStudentSession(request);
  if (!session) {
    return unauthorizedStudentResponse();
  }

  const result = submitStudentExam({
    sessionId: session.sessionId,
    sessionSecret: session.sessionSecret,
  });

  if (!result.ok) {
    if (result.code === "UNAUTHORIZED") {
      return unauthorizedStudentResponse();
    }
    return NextResponse.json(
      {
        ok: false,
        code: "NOT_FOUND",
        message: "Sesi ujian tidak ditemukan.",
      },
      { status: 404 }
    );
  }

  // Never include totalScore, correctCount, or subjectScores in the student response.
  const response = NextResponse.json({
    ok: true,
    status: "SUBMITTED",
  });
  clearStudentCookie(response);
  return response;
}
