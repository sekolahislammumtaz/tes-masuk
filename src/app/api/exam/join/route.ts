import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { appSettings } from "@/db/schema";
import { getClientIp, isIpAllowed } from "@/lib/auth";
import { LEVELS } from "@/lib/constants";
import { joinOrResumeExam, type JoinExamErrorCode } from "@/lib/exam-engine";
import {
  attachStudentCookie,
  ensureExamReady,
  parseValidatedBody,
  readStudentSession,
} from "@/lib/student-session";

const joinRequestSchema = z.object({
  level: z.enum(LEVELS, { message: "Pilih jenjang SMP atau SMA." }),
  studentName: z
    .string()
    .trim()
    .min(1, "Nama lengkap wajib diisi.")
    .max(120, "Nama lengkap maksimal 120 karakter."),
  originSchool: z
    .string()
    .trim()
    .min(1, "Asal sekolah wajib diisi.")
    .max(120, "Asal sekolah maksimal 120 karakter."),
  tokenCode: z
    .string()
    .trim()
    .min(1, "Token ujian wajib diisi.")
    .max(64, "Token ujian maksimal 64 karakter."),
  resumeCode: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || /^\d{4}$/.test(value),
      "Kode lanjut harus berupa 4 digit angka."
    )
    .optional(),
});

const JOIN_ERROR_STATUS: Record<JoinExamErrorCode, number> = {
  INVALID_TOKEN: 400,
  LEVEL_MISMATCH: 400,
  TOKEN_INACTIVE: 403,
  BANK_INCOMPLETE: 503,
  ALREADY_SUBMITTED: 409,
  RESUME_CODE_REQUIRED: 409,
  INVALID_RESUME_CODE: 401,
};

export async function POST(request: NextRequest): Promise<NextResponse> {
  ensureExamReady();

  const parsed = await parseValidatedBody(request, joinRequestSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const db = getDb();
  const allowedSetting = db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "allowedIpPrefixes"))
    .get();

  const clientIp = getClientIp(request.headers);
  if (!isIpAllowed(clientIp, allowedSetting?.value ?? "")) {
    return NextResponse.json(
      {
        ok: false,
        code: "IP_BLOCKED",
        message: "Akses ujian hanya diizinkan dari jaringan yang terdaftar.",
      },
      { status: 403 }
    );
  }

  const existingCookie = readStudentSession(request);
  const result = joinOrResumeExam({
    level: parsed.data.level,
    studentName: parsed.data.studentName,
    originSchool: parsed.data.originSchool,
    tokenCode: parsed.data.tokenCode,
    currentSessionSecret: existingCookie?.sessionSecret ?? null,
    resumeCode: parsed.data.resumeCode || undefined,
    ipAddress: clientIp,
    userAgent: request.headers.get("user-agent") ?? "",
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: result.code,
        message: result.message,
      },
      { status: JOIN_ERROR_STATUS[result.code] }
    );
  }

  const response = NextResponse.json({
    ok: true,
    resumeCode: result.resumeCode,
    resumed: result.resumed,
  });
  attachStudentCookie(response, result.sessionId, result.sessionSecret);
  return response;
}
