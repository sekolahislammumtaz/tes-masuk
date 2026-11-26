import { NextRequest, NextResponse } from "next/server";
import { getStudentExamState } from "@/lib/exam-engine";
import {
  ensureExamReady,
  readStudentSession,
  unauthorizedStudentResponse,
} from "@/lib/student-session";

export async function GET(request: NextRequest): Promise<NextResponse> {
  ensureExamReady();

  const session = readStudentSession(request);
  if (!session) {
    return unauthorizedStudentResponse();
  }

  const state = getStudentExamState(session.sessionId, session.sessionSecret);
  if (!state) {
    return unauthorizedStudentResponse(
      "Sesi ujian tidak ditemukan atau sedang aktif di perangkat lain."
    );
  }

  if (state.status === "SUBMITTED") {
    return NextResponse.json({
      ok: false,
      status: "SUBMITTED",
    });
  }

  // Explicitly project student-safe fields so scores or answer keys can never leak.
  return NextResponse.json({
    sessionId: state.sessionId,
    level: state.level,
    studentName: state.studentName,
    originSchool: state.originSchool,
    resumeCode: state.resumeCode,
    status: state.status,
    serverNow: state.serverNow,
    startedAt: state.startedAt,
    expiresAt: state.expiresAt,
    violationCount: state.violationCount,
    violationsPerLock: state.violationsPerLock,
    lockDurationSeconds: state.lockDurationSeconds,
    lockedUntil: state.lockedUntil,
    questions: state.questions.map((q) => ({
      orderIndex: q.orderIndex,
      subject: q.subject,
      subjectLabel: q.subjectLabel,
      questionText: q.questionText,
      options: q.options.map((opt) => ({
        key: opt.key,
        text: opt.text,
      })),
      selectedOption: q.selectedOption,
    })),
  });
}
