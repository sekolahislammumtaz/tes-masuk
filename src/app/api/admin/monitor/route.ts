import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { examSessions, examTokens, sessionQuestions } from "@/db/schema";
import {
  invalidIdResponse,
  parsePositiveIntId,
  requireAdminSession,
} from "@/lib/admin-session";
import { LEVELS, type ExamLevel } from "@/lib/constants";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const sp = request.nextUrl.searchParams;
  const levelParam = sp.get("level")?.trim() || "";
  const tokenIdParam = sp.get("tokenId")?.trim() || "";
  const statusParam = sp.get("status")?.trim() || "";
  const limitParam = sp.get("limit")?.trim() || "";
  const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : 200;
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(500, Math.max(1, parsedLimit))
    : 200;

  if (levelParam && !LEVELS.includes(levelParam as ExamLevel)) {
    return NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Filter jenjang tidak valid." },
      { status: 400 }
    );
  }

  let tokenId: number | null = null;
  if (tokenIdParam) {
    tokenId = parsePositiveIntId(tokenIdParam);
    if (tokenId === null) {
      return invalidIdResponse("Token ID");
    }
  }

  if (statusParam && statusParam !== "IN_PROGRESS" && statusParam !== "SUBMITTED") {
    return NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Filter status tidak valid." },
      { status: 400 }
    );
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
      id: examSessions.id,
      tokenId: examSessions.tokenId,
      tokenCode: examTokens.code,
      tokenLabel: examTokens.label,
      level: examSessions.level,
      studentName: examSessions.studentName,
      originSchool: examSessions.originSchool,
      resumeCode: examSessions.resumeCode,
      takeoverUnlocked: examSessions.takeoverUnlocked,
      status: examSessions.status,
      startedAt: examSessions.startedAt,
      expiresAt: examSessions.expiresAt,
      submittedAt: examSessions.submittedAt,
      violationCount: examSessions.violationCount,
      lockedUntil: examSessions.lockedUntil,
      ipAddress: examSessions.ipAddress,
    })
    .from(examSessions)
    .innerJoin(examTokens, eq(examSessions.tokenId, examTokens.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(examSessions.startedAt), desc(examSessions.id))
    .limit(limit)
    .all();

  const sessionIds = rows.map((r) => r.id);
  const progressBySession = new Map<number, { answered: number; total: number }>();
  if (sessionIds.length > 0) {
    const counts = db
      .select({
        sessionId: sessionQuestions.sessionId,
        total: sql<number>`count(*)`,
        answered: sql<number>`sum(case when ${sessionQuestions.selectedOption} is not null then 1 else 0 end)`,
      })
      .from(sessionQuestions)
      .where(inArray(sessionQuestions.sessionId, sessionIds))
      .groupBy(sessionQuestions.sessionId)
      .all();

    for (const c of counts) {
      progressBySession.set(c.sessionId, {
        answered: Number(c.answered ?? 0),
        total: Number(c.total ?? 0),
      });
    }
  }

  const serverNow = Date.now();
  const sessions = rows.map((row) => {
    const progress = progressBySession.get(row.id) ?? { answered: 0, total: 0 };
    const isLocked =
      row.status === "IN_PROGRESS" &&
      row.lockedUntil !== null &&
      row.lockedUntil > serverNow;

    return {
      ...row,
      isLocked,
      answeredCount: progress.answered,
      totalQuestions: progress.total,
    };
  });

  return NextResponse.json({
    ok: true,
    serverNow,
    sessions,
  });
}
