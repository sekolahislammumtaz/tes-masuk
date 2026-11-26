import { desc, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { examTokens } from "@/db/schema";
import { requireAdminSession } from "@/lib/admin-session";
import {
  DEFAULT_QUESTIONS_PER_SUBJECT,
  LEVELS,
  SUBJECTS,
  SUBJECT_LABELS,
} from "@/lib/constants";
import { getTokenReadiness } from "@/lib/exam-engine";
import { parseValidatedBody } from "@/lib/student-session";

const createTokenSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, "Kode token minimal 3 karakter.")
    .max(64, "Kode token maksimal 64 karakter."),
  label: z
    .string()
    .trim()
    .min(1, "Label sesi token wajib diisi.")
    .max(120, "Label token maksimal 120 karakter."),
  level: z.enum(LEVELS, { message: "Jenjang harus SMP atau SMA." }),
  durationMinutes: z
    .number()
    .int()
    .min(5, "Durasi minimal 5 menit.")
    .max(300, "Durasi maksimal 300 menit.")
    .default(90),
  questionsPerSubject: z
    .number()
    .int()
    .min(1, "Minimal 1 soal per mapel.")
    .max(100, "Maksimal 100 soal per mapel.")
    .default(DEFAULT_QUESTIONS_PER_SUBJECT),
  isActive: z.boolean().default(true),
  expiresAt: z.number().int().positive().nullable().optional(),
});

function formatIncompleteSubjectsMessage(
  level: string,
  required: number,
  counts: Record<(typeof SUBJECTS)[number], number>
): string {
  const lacking = SUBJECTS.filter((s) => counts[s] < required)
    .map((s) => `${SUBJECT_LABELS[s]} (${counts[s]}/${required})`)
    .join(", ");
  return `Bank soal ${level} belum mencukupi untuk mengaktifkan token: ${lacking}.`;
}

export async function GET(): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const db = getDb();
  const rows = db
    .select()
    .from(examTokens)
    .orderBy(desc(examTokens.createdAt), desc(examTokens.id))
    .all();

  const tokens = rows.map((token) => ({
    ...token,
    readiness: getTokenReadiness(token.level, token.questionsPerSubject),
  }));

  const levelReadiness = {
    SMP: getTokenReadiness("SMP", DEFAULT_QUESTIONS_PER_SUBJECT),
    SMA: getTokenReadiness("SMA", DEFAULT_QUESTIONS_PER_SUBJECT),
  };

  return NextResponse.json({
    ok: true,
    tokens,
    levelReadiness,
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = await parseValidatedBody(request, createTokenSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const normalizedCode = parsed.data.code.toUpperCase();
  const db = getDb();
  const duplicate = db
    .select({ id: examTokens.id })
    .from(examTokens)
    .where(sql`lower(${examTokens.code}) = lower(${normalizedCode})`)
    .get();

  if (duplicate) {
    return NextResponse.json(
      {
        ok: false,
        code: "DUPLICATE_TOKEN",
        message: "Kode token sudah terdaftar. Gunakan kode lain.",
      },
      { status: 409 }
    );
  }

  const readiness = getTokenReadiness(
    parsed.data.level,
    parsed.data.questionsPerSubject
  );
  if (parsed.data.isActive && !readiness.ready) {
    return NextResponse.json(
      {
        ok: false,
        code: "BANK_INCOMPLETE",
        message: formatIncompleteSubjectsMessage(
          parsed.data.level,
          parsed.data.questionsPerSubject,
          readiness.counts
        ),
        readiness,
      },
      { status: 400 }
    );
  }

  const inserted = db
    .insert(examTokens)
    .values({
      code: normalizedCode,
      label: parsed.data.label,
      level: parsed.data.level,
      durationMinutes: parsed.data.durationMinutes,
      questionsPerSubject: parsed.data.questionsPerSubject,
      isActive: parsed.data.isActive,
      expiresAt: parsed.data.expiresAt ?? null,
      createdAt: Date.now(),
    })
    .returning()
    .get();

  return NextResponse.json(
    {
      ok: true,
      token: {
        ...inserted,
        readiness,
      },
    },
    { status: 201 }
  );
}
