import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { examSessions, examTokens } from "@/db/schema";
import {
  invalidIdResponse,
  parsePositiveIntId,
  requireAdminSession,
} from "@/lib/admin-session";
import { SUBJECTS, SUBJECT_LABELS } from "@/lib/constants";
import { getTokenReadiness } from "@/lib/exam-engine";
import { parseValidatedBody } from "@/lib/student-session";

const patchTokenSchema = z
  .object({
    label: z.string().trim().min(1).max(120).optional(),
    durationMinutes: z.number().int().min(5).max(300).optional(),
    questionsPerSubject: z.number().int().min(1).max(100).optional(),
    isActive: z.boolean().optional(),
    expiresAt: z.number().int().positive().nullable().optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    { message: "Minimal satu kolom token harus diubah." }
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await context.params;
  const tokenId = parsePositiveIntId(rawId);
  if (tokenId === null) {
    return invalidIdResponse("ID token");
  }

  const parsed = await parseValidatedBody(request, patchTokenSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const db = getDb();
  const existing = db
    .select()
    .from(examTokens)
    .where(eq(examTokens.id, tokenId))
    .get();

  if (!existing) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Token tidak ditemukan." },
      { status: 404 }
    );
  }

  const nextIsActive = parsed.data.isActive ?? existing.isActive;
  const nextQuestionsPerSubject =
    parsed.data.questionsPerSubject ?? existing.questionsPerSubject;
  const readiness = getTokenReadiness(existing.level, nextQuestionsPerSubject);

  if (nextIsActive && !readiness.ready) {
    const lacking = SUBJECTS.filter((s) => readiness.counts[s] < nextQuestionsPerSubject)
      .map((s) => `${SUBJECT_LABELS[s]} (${readiness.counts[s]}/${nextQuestionsPerSubject})`)
      .join(", ");
    return NextResponse.json(
      {
        ok: false,
        code: "BANK_INCOMPLETE",
        message: `Bank soal ${existing.level} belum mencukupi untuk mengaktifkan token: ${lacking}.`,
        readiness,
      },
      { status: 400 }
    );
  }

  const updated = db
    .update(examTokens)
    .set({
      label: parsed.data.label ?? existing.label,
      durationMinutes: parsed.data.durationMinutes ?? existing.durationMinutes,
      questionsPerSubject: nextQuestionsPerSubject,
      isActive: nextIsActive,
      expiresAt:
        parsed.data.expiresAt !== undefined ? parsed.data.expiresAt : existing.expiresAt,
    })
    .where(eq(examTokens.id, tokenId))
    .returning()
    .get();

  return NextResponse.json({
    ok: true,
    token: {
      ...updated,
      readiness,
    },
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await context.params;
  const tokenId = parsePositiveIntId(rawId);
  if (tokenId === null) {
    return invalidIdResponse("ID token");
  }

  const db = getDb();
  const existing = db
    .select({ id: examTokens.id })
    .from(examTokens)
    .where(eq(examTokens.id, tokenId))
    .get();

  if (!existing) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Token tidak ditemukan." },
      { status: 404 }
    );
  }

  const usedSession = db
    .select({ id: examSessions.id })
    .from(examSessions)
    .where(eq(examSessions.tokenId, tokenId))
    .limit(1)
    .get();

  if (usedSession) {
    return NextResponse.json(
      {
        ok: false,
        code: "TOKEN_IN_USE",
        message:
          "Token sudah memiliki sesi peserta dan tidak dapat dihapus; nonaktifkan token sebagai gantinya.",
      },
      { status: 409 }
    );
  }

  db.delete(examTokens).where(eq(examTokens.id, tokenId)).run();
  return NextResponse.json({ ok: true });
}
