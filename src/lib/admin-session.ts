import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { ensureDatabaseInitialized, getDb } from "@/db";
import { examSessions, examTokens, sessionQuestions } from "@/db/schema";
import {
  ensureInitialAdmin,
  requireAdminFromCookies,
  type AdminCookieSession,
} from "@/lib/auth";
import { LEVELS, SUBJECTS, type ExamLevel, type SubjectCode } from "@/lib/constants";
import type { AdminResultRow } from "@/lib/csv";
import type { SubjectScoreSummary } from "@/lib/exam-engine";

export const ADMIN_COOKIE_TTL_SECONDS = 60 * 60 * 12;

/** Ensures database schema and initial admin account exist idempotently. */
export function ensureAdminReady(): void {
  ensureDatabaseInitialized();
  ensureInitialAdmin();
}

/** Verifies admin session cookie or returns a standardized 401 NextResponse. */
export async function requireAdminSession(): Promise<
  { ok: true; admin: AdminCookieSession } | { ok: false; response: NextResponse }
> {
  ensureAdminReady();
  const admin = await requireAdminFromCookies();
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message: "Sesi admin tidak valid atau telah berakhir.",
        },
        { status: 401 }
      ),
    };
  }
  return { ok: true, admin };
}

/** Parses a strict positive integer route parameter. */
export function parsePositiveIntId(rawId: string): number | null {
  if (!/^\d+$/.test(rawId)) {
    return null;
  }
  const parsed = Number.parseInt(rawId, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Returns a standardized 400 response for invalid numeric route IDs. */
export function invalidIdResponse(label = "ID"): NextResponse {
  return NextResponse.json(
    { ok: false, code: "INVALID_ID", message: `${label} tidak valid.` },
    { status: 400 }
  );
}

function parseSubjectScoresJson(
  raw: string | null
): Record<SubjectCode, SubjectScoreSummary> | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as Record<SubjectCode, SubjectScoreSummary>;
  } catch {
    return null;
  }
}

/** Queries filtered and sorted exam results for admin table and CSV export. */
export function queryAdminResults(searchParams: URLSearchParams): {
  ok: true;
  results: AdminResultRow[];
} | {
  ok: false;
  response: NextResponse;
} {
  const levelParam = searchParams.get("level")?.trim() || "";
  const tokenIdParam = searchParams.get("tokenId")?.trim() || "";
  const statusParam = searchParams.get("status")?.trim() || "";
  const search = searchParams.get("search")?.trim().toLowerCase() || "";
  const sort = searchParams.get("sort")?.trim() || "recent";

  if (levelParam && !LEVELS.includes(levelParam as ExamLevel)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: "VALIDATION_ERROR", message: "Filter jenjang tidak valid." },
        { status: 400 }
      ),
    };
  }

  let tokenId: number | null = null;
  if (tokenIdParam) {
    tokenId = parsePositiveIntId(tokenIdParam);
    if (tokenId === null) {
      return {
        ok: false,
        response: invalidIdResponse("Token ID"),
      };
    }
  }

  if (statusParam && statusParam !== "IN_PROGRESS" && statusParam !== "SUBMITTED") {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: "VALIDATION_ERROR", message: "Filter status tidak valid." },
        { status: 400 }
      ),
    };
  }

  const db = getDb();
  const conditions = [];
  if (levelParam) {
    conditions.push(eq(examSessions.level, levelParam as ExamLevel));
  }
  if (tokenId !== null) {
    conditions.push(eq(examSessions.tokenId, tokenId));
  }
  if (statusParam) {
    conditions.push(eq(examSessions.status, statusParam as "IN_PROGRESS" | "SUBMITTED"));
  }

  const rows = db
    .select({
      sessionId: examSessions.id,
      studentName: examSessions.studentName,
      originSchool: examSessions.originSchool,
      level: examSessions.level,
      tokenCode: examTokens.code,
      tokenLabel: examTokens.label,
      questionsPerSubject: examTokens.questionsPerSubject,
      status: examSessions.status,
      startedAt: examSessions.startedAt,
      submittedAt: examSessions.submittedAt,
      violationCount: examSessions.violationCount,
      correctCount: examSessions.correctCount,
      totalScore: examSessions.totalScore,
      subjectScoresJson: examSessions.subjectScoresJson,
    })
    .from(examSessions)
    .innerJoin(examTokens, eq(examSessions.tokenId, examTokens.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(examSessions.startedAt), desc(examSessions.id))
    .all();

  const filtered = search
    ? rows.filter(
        (row) =>
          row.studentName.toLowerCase().includes(search) ||
          row.originSchool.toLowerCase().includes(search) ||
          row.tokenCode.toLowerCase().includes(search)
      )
    : rows;

  const sessionIds = filtered.map((r) => r.sessionId);
  const questionCountsBySession = new Map<number, number>();
  if (sessionIds.length > 0) {
    const countRows = db
      .select({
        sessionId: sessionQuestions.sessionId,
        total: sql<number>`count(*)`,
      })
      .from(sessionQuestions)
      .where(inArray(sessionQuestions.sessionId, sessionIds))
      .groupBy(sessionQuestions.sessionId)
      .all();

    for (const c of countRows) {
      questionCountsBySession.set(c.sessionId, Number(c.total));
    }
  }

  const results: AdminResultRow[] = filtered.map((row) => {
    const subjectScores = parseSubjectScoresJson(row.subjectScoresJson);
    const totalFromScores = subjectScores
      ? SUBJECTS.reduce((sum, s) => sum + (subjectScores[s]?.total ?? 0), 0)
      : null;

    return {
      sessionId: row.sessionId,
      studentName: row.studentName,
      originSchool: row.originSchool,
      level: row.level,
      tokenCode: row.tokenCode,
      tokenLabel: row.tokenLabel,
      status: row.status,
      startedAt: row.startedAt,
      submittedAt: row.submittedAt,
      violationCount: row.violationCount,
      correctCount: row.correctCount,
      totalQuestions:
        totalFromScores ??
        questionCountsBySession.get(row.sessionId) ??
        row.questionsPerSubject * SUBJECTS.length,
      totalScore: row.totalScore,
      subjectScores,
    };
  });

  if (sort === "score_desc") {
    results.sort((a, b) => (b.totalScore ?? -1) - (a.totalScore ?? -1));
  } else if (sort === "score_asc") {
    results.sort((a, b) => (a.totalScore ?? 101) - (b.totalScore ?? 101));
  }

  return { ok: true, results };
}
