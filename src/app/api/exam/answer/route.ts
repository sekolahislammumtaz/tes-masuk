import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { OPTION_KEYS } from "@/lib/constants";
import { saveStudentAnswer } from "@/lib/exam-engine";
import {
  ensureExamReady,
  parseValidatedBody,
  readStudentSession,
  unauthorizedStudentResponse,
} from "@/lib/student-session";

const answerRequestSchema = z.object({
  orderIndex: z.number().int().min(0, "Nomor soal tidak valid."),
  selectedOption: z.enum(OPTION_KEYS, { message: "Pilihan jawaban tidak valid." }),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  ensureExamReady();

  const session = readStudentSession(request);
  if (!session) {
    return unauthorizedStudentResponse();
  }

  const parsed = await parseValidatedBody(request, answerRequestSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const result = saveStudentAnswer({
    sessionId: session.sessionId,
    sessionSecret: session.sessionSecret,
    orderIndex: parsed.data.orderIndex,
    selectedOption: parsed.data.selectedOption,
  });

  if (!result.ok) {
    switch (result.code) {
      case "UNAUTHORIZED":
        return unauthorizedStudentResponse();
      case "LOCKED":
        return NextResponse.json(
          {
            ok: false,
            code: "LOCKED",
            lockedUntil: result.lockedUntil,
            message: "Layar ujian sedang terkunci sementara.",
          },
          { status: 423 }
        );
      case "EXPIRED":
        return NextResponse.json(
          {
            ok: false,
            code: "EXPIRED",
            message: "Waktu ujian telah berakhir dan jawaban telah dikumpulkan.",
          },
          { status: 409 }
        );
      case "SUBMITTED":
        return NextResponse.json(
          {
            ok: false,
            code: "SUBMITTED",
            message: "Ujian sudah dikumpulkan.",
          },
          { status: 409 }
        );
      case "INVALID_QUESTION":
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_QUESTION",
            message: "Soal tidak ditemukan pada sesi ini.",
          },
          { status: 400 }
        );
    }
  }

  return NextResponse.json({
    ok: true,
    savedAt: result.savedAt,
  });
}
