import crypto from "node:crypto";
import { cookies } from "next/headers";
import { ensureDatabaseInitialized, getDb } from "@/db";
import { admins } from "@/db/schema";
import { getEnv } from "@/lib/env";

export const ADMIN_COOKIE_NAME = "mumtaz_admin_session";
export const STUDENT_COOKIE_NAME = "mumtaz_exam_session";

const SCRYPT_KEY_LEN = 64;

export interface SessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge?: number;
}

export interface AdminCookieSession {
  adminId: number;
  username: string;
}

/** Hashes a password with a random 16-byte salt using scrypt. */
export function hashPassword(password: string): string {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const hashHex = crypto.scryptSync(password, saltHex, SCRYPT_KEY_LEN).toString("hex");
  return `scrypt$${saltHex}$${hashHex}`;
}

/** Verifies a password against a stored `scrypt$<saltHex>$<hashHex>` digest in constant time. */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3) {
    return false;
  }
  const [algorithm, saltHex, hashHex] = parts;
  if (
    algorithm !== "scrypt" ||
    !saltHex ||
    !hashHex ||
    hashHex.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(hashHex)
  ) {
    return false;
  }

  const expected = Buffer.from(hashHex, "hex");
  const derived = crypto.scryptSync(password, saltHex, expected.length);
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

/** Signs a JSON payload with HMAC-SHA256 in `<payloadB64>.<sigB64>` base64url format. */
export function signToken(
  payload: Record<string, unknown>,
  secret: string,
  ttlSeconds?: number
): string {
  const body: Record<string, unknown> =
    typeof ttlSeconds === "number"
      ? { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }
      : { ...payload };

  const payloadB64 = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

/** Verifies an HMAC-SHA256 token signature and optional `exp` timestamp (seconds). */
export function verifySignedToken<T extends Record<string, unknown>>(
  token: string,
  secret: string
): T | null {
  if (!token || !secret) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) {
    return null;
  }

  const expectedSigB64 = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  const providedBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSigB64, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  let parsed: unknown;
  try {
    const json = Buffer.from(payloadB64, "base64url").toString("utf8");
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if ("exp" in record && record.exp !== undefined) {
    if (typeof record.exp !== "number" || !Number.isFinite(record.exp)) {
      return null;
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (record.exp <= nowSeconds) {
      return null;
    }
  }

  return record as T;
}

/** Returns cookie attributes honoring HTTPS-by-default in production and `COOKIE_SECURE` overrides. */
export function getCookieOptions(
  maxAgeSeconds?: number,
  overrideEnv?: Record<string, string | undefined>
): SessionCookieOptions {
  const env = getEnv(overrideEnv);
  const options: SessionCookieOptions = {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: "lax",
    path: "/",
  };
  if (typeof maxAgeSeconds === "number") {
    options.maxAge = maxAgeSeconds;
  }
  return options;
}

function stripIpv6MappedPrefix(ip: string): string {
  return ip.trim().replace(/^::ffff:/i, "");
}

/** Resolves client IP, trusting proxy headers only when `trustProxy` is enabled. */
export function getClientIp(
  headers: Headers,
  overrideEnv?: Record<string, string | undefined>
): string {
  const env = getEnv(overrideEnv);
  if (!env.trustProxy) {
    return "127.0.0.1";
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const parts = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const rightmost = parts.at(-1);
    if (rightmost) {
      return rightmost;
    }
  }

  return "127.0.0.1";
}

/** Checks if `clientIp` matches any comma/newline-separated IP prefix or exact IP. */
export function isIpAllowed(clientIp: string, allowedPrefixesRaw: string): boolean {
  const entries = allowedPrefixesRaw
    .split(/[\n,]+/)
    .map((entry) => stripIpv6MappedPrefix(entry))
    .filter((entry) => entry.length > 0);

  if (entries.length === 0) {
    return true;
  }

  const normalizedIp = stripIpv6MappedPrefix(clientIp);
  if (!normalizedIp) {
    return false;
  }

  return entries.some((entry) => {
    if (normalizedIp === entry) {
      return true;
    }
    if (entry.endsWith(".") || entry.endsWith(":")) {
      return normalizedIp.startsWith(entry);
    }
    return normalizedIp.startsWith(`${entry}.`) || normalizedIp.startsWith(`${entry}:`);
  });
}

/** Seeds the initial admin account from environment variables if the `admins` table is empty. */
export function ensureInitialAdmin(dbPath?: string): void {
  ensureDatabaseInitialized(dbPath);
  const db = getDb(dbPath);

  const existing = db.select({ id: admins.id }).from(admins).limit(1).get();
  if (existing) {
    return;
  }

  const env = getEnv();
  if (!env.adminPassword) {
    throw new Error("ADMIN_PASSWORD must be set to seed initial admin in production");
  }

  const passwordHash = hashPassword(env.adminPassword);
  db.insert(admins)
    .values({
      username: env.adminUsername,
      passwordHash,
    })
    .onConflictDoNothing()
    .run();
}

/** Reads and verifies the signed admin session cookie from Next.js request cookies. */
export async function requireAdminFromCookies(): Promise<AdminCookieSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const env = getEnv();
  const payload = verifySignedToken<{
    adminId?: unknown;
    username?: unknown;
    role?: unknown;
  }>(token, env.sessionSecret);

  if (!payload) {
    return null;
  }
  if (payload.role !== undefined && payload.role !== "admin") {
    return null;
  }
  if (
    typeof payload.adminId !== "number" ||
    !Number.isInteger(payload.adminId) ||
    typeof payload.username !== "string" ||
    payload.username.length === 0
  ) {
    return null;
  }

  return {
    adminId: payload.adminId,
    username: payload.username,
  };
}
