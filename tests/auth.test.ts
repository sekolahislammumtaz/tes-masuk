import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDb, getDb } from "@/db";
import { admins } from "@/db/schema";
import { getEnv } from "@/lib/env";
import {
  ADMIN_COOKIE_NAME,
  STUDENT_COOKIE_NAME,
  hashPassword,
  verifyPassword,
  signToken,
  verifySignedToken,
  getCookieOptions,
  getClientIp,
  isIpAllowed,
  ensureInitialAdmin,
  requireAdminFromCookies,
} from "@/lib/auth";

const mockCookieGet = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mockCookieGet,
  }),
}));

const createdDbs: Array<{ dir: string; dbPath: string }> = [];

afterEach(() => {
  for (const item of createdDbs.splice(0)) {
    closeDb(item.dbPath);
    fs.rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("auth helpers", () => {
  it("exports expected cookie names", () => {
    expect(ADMIN_COOKIE_NAME).toBe("mumtaz_admin_session");
    expect(STUDENT_COOKIE_NAME).toBe("mumtaz_exam_session");
  });

  it("hashes and verifies passwords with scrypt and rejects wrong passwords", () => {
    const hash = hashPassword("s3cr3t-pass!");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash.split("$")).toHaveLength(3);

    const hash2 = hashPassword("s3cr3t-pass!");
    expect(hash2).not.toBe(hash);

    expect(verifyPassword("s3cr3t-pass!", hash)).toBe(true);
    expect(verifyPassword("wrong-pass", hash)).toBe(false);
    expect(verifyPassword("s3cr3t-pass!", "invalid-hash-format")).toBe(false);
    expect(verifyPassword("s3cr3t-pass!", "scrypt$abc$not-even-hex")).toBe(false);
  });

  it("signs and verifies HMAC-SHA256 tokens and rejects tampered or expired tokens", () => {
    const secret = "test-secret-key-at-least-32-chars!!";
    const token = signToken({ adminId: 1, username: "admin" }, secret, 3600);
    expect(token.split(".")).toHaveLength(2);

    const verified = verifySignedToken<{ adminId: number; username: string; exp: number }>(
      token,
      secret
    );
    expect(verified).not.toBeNull();
    expect(verified?.adminId).toBe(1);
    expect(verified?.username).toBe("admin");
    expect(typeof verified?.exp).toBe("number");

    const [payloadB64, sigB64] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ adminId: 999, username: "hacker" }),
      "utf8"
    ).toString("base64url");
    expect(verifySignedToken(`${tamperedPayload}.${sigB64}`, secret)).toBeNull();
    expect(verifySignedToken(`${payloadB64}.tamperedSig`, secret)).toBeNull();
    expect(verifySignedToken(token, "wrong-secret")).toBeNull();

    const expiredToken = signToken({ adminId: 1, username: "admin" }, secret, -10);
    expect(verifySignedToken(expiredToken, secret)).toBeNull();

    const noExpiryToken = signToken({ sessionId: 42 }, secret);
    expect(verifySignedToken<{ sessionId: number }>(noExpiryToken, secret)).toEqual({
      sessionId: 42,
    });
  });

  it("computes cookie options respecting NODE_ENV and COOKIE_SECURE override", () => {
    const prodOpts = getCookieOptions(3600, {
      NODE_ENV: "production",
      SESSION_SECRET: "x".repeat(32),
    });
    expect(prodOpts).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });

    const overrideOpts = getCookieOptions(3600, {
      NODE_ENV: "production",
      SESSION_SECRET: "x".repeat(32),
      COOKIE_SECURE: "false",
    });
    expect(overrideOpts).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });

    const sessionOnlyOpts = getCookieOptions(undefined, {
      NODE_ENV: "development",
    });
    expect(sessionOnlyOpts).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      path: "/",
    });
  });

  it("resolves client IP based on TRUST_PROXY and evaluates IP whitelist prefixes", () => {
    const proxiedHeaders = new Headers({
      "x-forwarded-for": "203.0.113.5, 10.0.0.1",
      "x-real-ip": "10.0.0.2",
    });

    // Prefers x-real-ip when TRUST_PROXY=true
    expect(
      getClientIp(proxiedHeaders, {
        NODE_ENV: "production",
        SESSION_SECRET: "x".repeat(32),
        TRUST_PROXY: "true",
      })
    ).toBe("10.0.0.2");

    // Uses rightmost non-empty IP from x-forwarded-for when x-real-ip is absent
    expect(
      getClientIp(
        new Headers({ "x-forwarded-for": "192.168.10.5, 203.0.113.9" }),
        { TRUST_PROXY: "true" }
      )
    ).toBe("203.0.113.9");

    expect(
      getClientIp(new Headers({ "x-real-ip": "192.168.10.25" }), {
        TRUST_PROXY: "true",
      })
    ).toBe("192.168.10.25");

    // Ignores both x-real-ip and x-forwarded-for when TRUST_PROXY=false
    expect(
      getClientIp(proxiedHeaders, {
        TRUST_PROXY: "false",
      })
    ).toBe("127.0.0.1");

    expect(
      getClientIp(new Headers({ "x-real-ip": "192.168.10.25" }), {
        TRUST_PROXY: "false",
      })
    ).toBe("127.0.0.1");

    expect(
      getClientIp(new Headers({ "x-forwarded-for": "203.0.113.5" }), {
        TRUST_PROXY: "false",
      })
    ).toBe("127.0.0.1");

    expect(isIpAllowed("192.168.1.5", "")).toBe(true);
    expect(isIpAllowed("192.168.1.5", "   \n  ")).toBe(true);
    expect(isIpAllowed("192.168.10.42", "10.0.0., 192.168.10.")).toBe(true);
    expect(isIpAllowed("::ffff:192.168.10.42", "192.168.10.")).toBe(true);
    expect(isIpAllowed("::ffff:192.168.1.5", "10.0.0.1\n192.168.1.5")).toBe(true);
    expect(isIpAllowed("192.168.1.50", "192.168.1.5")).toBe(false);
    expect(isIpAllowed("172.16.0.1", "192.168.10., 10.0.0.")).toBe(false);
  });

  it("seeds initial admin idempotently when admins table is empty", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-auth-"));
    const dbPath = path.join(tmpDir, "auth.db");
    createdDbs.push({ dir: tmpDir, dbPath });

    ensureInitialAdmin(dbPath);
    ensureInitialAdmin(dbPath);

    const db = getDb(dbPath);
    const rows = db.select().from(admins).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].username).toBe("admin");
    expect(verifyPassword("admin123", rows[0].passwordHash)).toBe(true);
  });

  it("reads and verifies admin session from Next.js cookies", async () => {
    const secret = getEnv().sessionSecret;

    mockCookieGet.mockReturnValueOnce(undefined);
    expect(await requireAdminFromCookies()).toBeNull();

    mockCookieGet.mockReturnValueOnce({ value: "tampered.token" });
    expect(await requireAdminFromCookies()).toBeNull();

    const studentToken = signToken({ adminId: 1, username: "admin", role: "student" }, secret, 60);
    mockCookieGet.mockReturnValueOnce({ value: studentToken });
    expect(await requireAdminFromCookies()).toBeNull();

    const validToken = signToken({ adminId: 7, username: "superadmin" }, secret, 60);
    mockCookieGet.mockReturnValueOnce({ value: validToken });
    expect(await requireAdminFromCookies()).toEqual({
      adminId: 7,
      username: "superadmin",
    });
    expect(mockCookieGet).toHaveBeenCalledWith(ADMIN_COOKIE_NAME);
  });
});
