import { asc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  examSessions,
  examTokens,
  sessionQuestions,
  violationLogs,
} from "@/db/schema";
import {
  invalidIdResponse,
  parsePositiveIntId,
  requireAdminSession,
} from "@/lib/admin-session";
import { SUBJECT_LABELS, type OptionKey, type SubjectCode } from "@/lib/constants";
import type { SubjectScoreSummary } from "@/lib/exam-engine";

export async function GET(
  _request: NextRequest,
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

  const db = getDb();
  const row = db
    .select({
      id: examSessions.id,
      tokenId: examSessions.tokenId,
      tokenCode: examTokens.code,
      tokenLabel: examTokens.label,
      level: examSessions.level,
      studentName: examSessions.studentName,
      originSchool: examSessions.originSchool,
      resumeCode: examSessions.resumeCode,
      status: examSessions.status,
      startedAt: examSessions.startedAt,
      expiresAt: examSessions.expiresAt,
      submittedAt: examSessions.submittedAt,
      violationCount: examSessions.violationCount,
      lockedUntil: examSessions.lockedUntil,
      totalScore: examSessions.totalScore,
      correctCount: examSessions.correctCount,
      subjectScoresJson: examSessions.subjectScoresJson,
      ipAddress: examSessions.ipAddress,
      userAgent: examSessions.userAgent,
    })
    .from(examSessions)
    .innerJoin(examTokens, eq(examSessions.tokenId, examTokens.id))
    .where(eq(examSessions.id, sessionId))
    .get();

  if (!row) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Hasil sesi ujian tidak ditemukan." },
      { status: 404 }
    );
  }

  let subjectScores: Record<SubjectCode, SubjectScoreSummary> | null = null;
  if (row.subjectScoresJson) {
    try {
      subjectScores = JSON.parse(
        row.subjectScoresJson
      ) as Record<SubjectCode, SubjectScoreSummary>;
    } catch {
      subjectScores = null;
    }
  }

  const sqRows = db
    .select()
    .from(sessionQuestions)
    .where(eq(sessionQuestions.sessionId, sessionId))
    .orderBy(asc(sessionQuestions.orderIndex))
    .all();

  const questionsDetail = sqRows.map((sq) => {
    let options: Array<{ key: OptionKey; text: string }> = [];
    try {
      options = JSON.parse(sq.optionsSnapshotJson) as Array<{
        key: OptionKey;
        text: string;
      }>;
    } catch {
      options = [];
    }

    return {
      orderIndex: sq.orderIndex,
      subject: sq.subject,
      subjectLabel: SUBJECT_LABELS[sq.subject],
      questionText: sq.questionTextSnapshot,
      options,
      selectedOption: sq.selectedOption ?? null,
      correctOption: sq.correctOptionSnapshot,
      isCorrect: sq.isCorrect ?? null,
      answeredAt: sq.answeredAt ?? null,
    };
  });

  const violations = db
    .select()
    .from(violationLogs)
    .where(eq(violationLogs.sessionId, sessionId))
    .orderBy(asc(violationLogs.createdAt), asc(violationLogs.id))
    .all();

  return NextResponse.json({
    ok: true,
    session: {
      id: row.id,
      tokenId: row.tokenId,
      tokenCode: row.tokenCode,
      tokenLabel: row.tokenLabel,
      level: row.level,
      studentName: row.studentName,
      originSchool: row.originSchool,
      resumeCode: row.resumeCode,
      status: row.status,
      startedAt: row.startedAt,
      expiresAt: row.expiresAt,
      submittedAt: row.submittedAt,
      violationCount: row.violationCount,
      lockedUntil: row.lockedUntil,
      totalScore: row.totalScore,
      correctCount: row.correctCount,
      totalQuestions: sqRows.length,
      subjectScores,
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
    },
    questions: questionsDetail,
    violations,
  });
}
