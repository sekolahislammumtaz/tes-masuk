import { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { ensureDatabaseInitialized } from "@/db";
import {
  STUDENT_COOKIE_NAME,
  ensureInitialAdmin,
  getCookieOptions,
  signToken,
  verifySignedToken,
} from "@/lib/auth";
import { getEnv } from "@/lib/env";

export const STUDENT_COOKIE_TTL_SECONDS = 60 * 60 * 6;

export interface StudentCookieSession {
  sessionId: number;
  sessionSecret: string;
}

/** Ensures SQLite schema and initial admin account are initialized idempotently. */
export function ensureExamReady(): void {
  ensureDatabaseInitialized();
  ensureInitialAdmin();
}

/** Extracts and verifies the signed student session cookie from a request. */
export function readStudentSession(request: NextRequest): StudentCookieSession | null {
  const token = request.cookies.get(STUDENT_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const payload = verifySignedToken<{
    sessionId?: unknown;
    sessionSecret?: unknown;
    role?: unknown;
  }>(token, getEnv().sessionSecret);

  if (!payload) {
    return null;
  }
  if (payload.role !== undefined && payload.role !== "student") {
    return null;
  }
  if (
    typeof payload.sessionId !== "number" ||
    !Number.isInteger(payload.sessionId) ||
    payload.sessionId <= 0 ||
    typeof payload.sessionSecret !== "string" ||
    payload.sessionSecret.length === 0
  ) {
    return null;
  }

  return {
    sessionId: payload.sessionId,
    sessionSecret: payload.sessionSecret,
  };
}

/** Attaches a signed HttpOnly student session cookie to a response. */
export function attachStudentCookie(
  response: NextResponse,
  sessionId: number,
  sessionSecret: string
): void {
  const signed = signToken(
    { sessionId, sessionSecret, role: "student" },
    getEnv().sessionSecret,
    STUDENT_COOKIE_TTL_SECONDS
  );
  response.cookies.set(
    STUDENT_COOKIE_NAME,
    signed,
    getCookieOptions(STUDENT_COOKIE_TTL_SECONDS)
  );
}

/** Clears the student session cookie on a response using matching cookie attributes. */
export function clearStudentCookie(response: NextResponse): void {
  response.cookies.set(STUDENT_COOKIE_NAME, "", getCookieOptions(0));
}

/** Parses and validates a JSON request body against a Zod schema. */
export async function parseValidatedBody<T>(
  request: NextRequest,
  schema: z.ZodType<T>
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: "INVALID_JSON", message: "Format permintaan tidak valid." },
        { status: 400 }
      ),
    };
  }

  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Data yang dikirim tidak valid.",
        },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

/** Standard 401 response for missing or invalid student session cookies. */
export function unauthorizedStudentResponse(
  message = "Sesi ujian tidak valid atau telah berakhir."
): NextResponse {
  return NextResponse.json(
    { ok: false, code: "UNAUTHORIZED", message },
    { status: 401 }
  );
}
