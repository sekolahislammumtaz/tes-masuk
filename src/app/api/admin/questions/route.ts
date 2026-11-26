import { and, desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { questions } from "@/db/schema";
import { requireAdminSession } from "@/lib/admin-session";
import {
  LEVELS,
  OPTION_KEYS,
  SUBJECTS,
  type ExamLevel,
  type SubjectCode,
} from "@/lib/constants";
import { parseValidatedBody } from "@/lib/student-session";

const createQuestionSchema = z.object({
  level: z.enum(LEVELS, { message: "Jenjang harus SMP atau SMA." }),
  subject: z.enum(SUBJECTS, { message: "Mata pelajaran tidak valid." }),
  questionText: z.string().trim().min(1, "Teks soal wajib diisi."),
  optionA: z.string().trim().min(1, "Opsi A wajib diisi."),
  optionB: z.string().trim().min(1, "Opsi B wajib diisi."),
  optionC: z.string().trim().min(1, "Opsi C wajib diisi."),
  optionD: z.string().trim().min(1, "Opsi D wajib diisi."),
  correctOption: z.enum(OPTION_KEYS, { message: "Kunci jawaban harus A–D." }),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const sp = request.nextUrl.searchParams;
  const levelParam = sp.get("level")?.trim() || "";
  const subjectParam = sp.get("subject")?.trim() || "";
  const includeArchivedParam = sp.get("includeArchived")?.trim() || "";
  const search = sp.get("search")?.trim().toLowerCase() || "";

  if (levelParam && !LEVELS.includes(levelParam as ExamLevel)) {
    return NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Filter jenjang tidak valid." },
      { status: 400 }
    );
  }
  if (subjectParam && !SUBJECTS.includes(subjectParam as SubjectCode)) {
    return NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Filter mata pelajaran tidak valid." },
      { status: 400 }
    );
  }

  const includeArchived =
    includeArchivedParam === "true" || includeArchivedParam === "1";

  const conditions = [];
  if (levelParam) {
    conditions.push(eq(questions.level, levelParam as ExamLevel));
  }
  if (subjectParam) {
    conditions.push(eq(questions.subject, subjectParam as SubjectCode));
  }
  if (!includeArchived) {
    conditions.push(eq(questions.isArchived, false));
  }

  const db = getDb();
  const rows = db
    .select()
    .from(questions)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(questions.id))
    .all();

  const filtered = search
    ? rows.filter((row) => row.questionText.toLowerCase().includes(search))
    : rows;

  return NextResponse.json({
    ok: true,
    questions: filtered,
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = await parseValidatedBody(request, createQuestionSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const now = Date.now();
  const db = getDb();
  const inserted = db
    .insert(questions)
    .values({
      ...parsed.data,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();

  return NextResponse.json(
    {
      ok: true,
      question: inserted,
    },
    { status: 201 }
  );
}
