import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { admins } from "@/db/schema";
import { ADMIN_COOKIE_TTL_SECONDS, ensureAdminReady } from "@/lib/admin-session";
import {
  ADMIN_COOKIE_NAME,
  getClientIp,
  getCookieOptions,
  signToken,
  verifyPassword,
} from "@/lib/auth";
import { getEnv } from "@/lib/env";
import {
  checkRateLimit,
  clearRateLimit,
  recordFailedAttempt,
} from "@/lib/rate-limit";
import { parseValidatedBody } from "@/lib/student-session";

const ADMIN_LOGIN_MAX_ATTEMPTS = 8;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60_000;

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi.").max(64),
  password: z.string().min(1, "Password wajib diisi.").max(200),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  ensureAdminReady();

  const clientIp = getClientIp(request.headers);
  const rateLimitKey = `admin-login:${clientIp}`;
  const limit = checkRateLimit(rateLimitKey, ADMIN_LOGIN_MAX_ATTEMPTS, ADMIN_LOGIN_WINDOW_MS);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        code: "RATE_LIMITED",
        message: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      }
    );
  }

  const parsed = await parseValidatedBody(request, loginSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const db = getDb();
  const admin = db
    .select()
    .from(admins)
    .where(eq(admins.username, parsed.data.username))
    .get();

  if (!admin || !verifyPassword(parsed.data.password, admin.passwordHash)) {
    recordFailedAttempt(rateLimitKey, ADMIN_LOGIN_WINDOW_MS);
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_CREDENTIALS",
        message: "Username atau password tidak sesuai.",
      },
      { status: 401 }
    );
  }

  clearRateLimit(rateLimitKey);

  const token = signToken(
    { adminId: admin.id, username: admin.username, role: "admin" },
    getEnv().sessionSecret,
    ADMIN_COOKIE_TTL_SECONDS
  );

  const response = NextResponse.json({
    ok: true,
    admin: {
      id: admin.id,
      username: admin.username,
    },
  });
  response.cookies.set(
    ADMIN_COOKIE_NAME,
    token,
    getCookieOptions(ADMIN_COOKIE_TTL_SECONDS)
  );
  return response;
}
