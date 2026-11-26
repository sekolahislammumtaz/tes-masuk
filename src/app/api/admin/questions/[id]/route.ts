import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import { questions, sessionQuestions } from "@/db/schema";
import {
  invalidIdResponse,
  parsePositiveIntId,
  requireAdminSession,
} from "@/lib/admin-session";
import { LEVELS, OPTION_KEYS, SUBJECTS } from "@/lib/constants";
import { parseValidatedBody } from "@/lib/student-session";

const patchQuestionSchema = z
  .object({
    level: z.enum(LEVELS, { message: "Jenjang harus SMP atau SMA." }).optional(),
    subject: z.enum(SUBJECTS, { message: "Mata pelajaran tidak valid." }).optional(),
    questionText: z.string().trim().min(1, "Teks soal tidak boleh kosong.").optional(),
    optionA: z.string().trim().min(1, "Opsi A tidak boleh kosong.").optional(),
    optionB: z.string().trim().min(1, "Opsi B tidak boleh kosong.").optional(),
    optionC: z.string().trim().min(1, "Opsi C tidak boleh kosong.").optional(),
    optionD: z.string().trim().min(1, "Opsi D tidak boleh kosong.").optional(),
    correctOption: z.enum(OPTION_KEYS, { message: "Kunci jawaban harus A–D." }).optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    { message: "Minimal satu kolom soal harus diubah." }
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
  const questionId = parsePositiveIntId(rawId);
  if (questionId === null) {
    return invalidIdResponse("ID soal");
  }

  const parsed = await parseValidatedBody(request, patchQuestionSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const sqlite = getSqlite();
  const db = getDb();

  const txResult = sqlite
    .transaction(() => {
      const existing = db
        .select()
        .from(questions)
        .where(eq(questions.id, questionId))
        .get();

      if (!existing) {
        return { found: false as const };
      }

      const referenced = db
        .select({ id: sessionQuestions.id })
        .from(sessionQuestions)
        .where(eq(sessionQuestions.questionId, questionId))
        .limit(1)
        .get();

      const now = Date.now();
      const merged = {
        level: parsed.data.level ?? existing.level,
        subject: parsed.data.subject ?? existing.subject,
        questionText: parsed.data.questionText ?? existing.questionText,
        optionA: parsed.data.optionA ?? existing.optionA,
        optionB: parsed.data.optionB ?? existing.optionB,
        optionC: parsed.data.optionC ?? existing.optionC,
        optionD: parsed.data.optionD ?? existing.optionD,
        correctOption: parsed.data.correctOption ?? existing.correctOption,
      };

      // Archive-and-insert when referenced by any exam session to protect historical snapshots.
      if (referenced && !existing.isArchived) {
        db.update(questions)
          .set({ isArchived: true, updatedAt: now })
          .where(eq(questions.id, questionId))
          .run();

        const created = db
          .insert(questions)
          .values({
            ...merged,
            isArchived: false,
            createdAt: now,
            updatedAt: now,
          })
          .returning()
          .get();

        return {
          found: true as const,
          question: created,
          archivedPreviousId: questionId,
        };
      }

      const updated = db
        .update(questions)
        .set({
          ...merged,
          updatedAt: now,
        })
        .where(eq(questions.id, questionId))
        .returning()
        .get();

      return {
        found: true as const,
        question: updated,
        archivedPreviousId: null,
      };
    })
    .immediate();

  if (!txResult.found) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Soal tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    question: txResult.question,
    archivedPreviousId: txResult.archivedPreviousId,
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
  const questionId = parsePositiveIntId(rawId);
  if (questionId === null) {
    return invalidIdResponse("ID soal");
  }

  const sqlite = getSqlite();
  const db = getDb();

  const txResult = sqlite
    .transaction(() => {
      const existing = db
        .select({ id: questions.id })
        .from(questions)
        .where(eq(questions.id, questionId))
        .get();

      if (!existing) {
        return { found: false as const };
      }

      const referenced = db
        .select({ id: sessionQuestions.id })
        .from(sessionQuestions)
        .where(eq(sessionQuestions.questionId, questionId))
        .limit(1)
        .get();

      if (referenced) {
        db.update(questions)
          .set({ isArchived: true, updatedAt: Date.now() })
          .where(eq(questions.id, questionId))
          .run();

        return { found: true as const, archived: true, deleted: false };
      }

      db.delete(questions).where(eq(questions.id, questionId)).run();
      return { found: true as const, archived: false, deleted: true };
    })
    .immediate();

  if (!txResult.found) {
    return NextResponse.json(
      { ok: false, code: "NOT_FOUND", message: "Soal tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    archived: txResult.archived,
    deleted: txResult.deleted,
  });
}
