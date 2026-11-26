import { describe, it, expect, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { closeDb, ensureDatabaseInitialized, getDb } from "@/db";
import { appSettings, examSessions, examTokens, questions, sessionQuestions } from "@/db/schema";
import { ADMIN_COOKIE_NAME, STUDENT_COOKIE_NAME, signToken } from "@/lib/auth";
import { OPTION_KEYS, SUBJECTS, type ExamLevel, type SubjectCode } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { resetAllRateLimitsForTests } from "@/lib/rate-limit";

import { POST as joinPost } from "@/app/api/exam/join/route";
import { GET as stateGet } from "@/app/api/exam/state/route";
import { POST as answerPost } from "@/app/api/exam/answer/route";
import { POST as violationPost } from "@/app/api/exam/violation/route";
import { POST as submitPost } from "@/app/api/exam/submit/route";

const FORBIDDEN_PRIVACY_KEYS = [
  "correctOption",
  "correctOptionSnapshot",
  "isCorrect",
  "totalScore",
  "correctCount",
  "subjectScores",
  "subjectScoresJson",
  "sessionSecret",
];

let originalDbPath: string | undefined;
let originalTrustProxy: string | undefined;
const createdDbs: Array<{ dir: string; dbPath: string }> = [];

function setupTestDb(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-student-api-"));
  const dbPath = path.join(tmpDir, "test.db");
  createdDbs.push({ dir: tmpDir, dbPath });
  process.env.DATABASE_PATH = dbPath;
  ensureDatabaseInitialized(dbPath);
  return dbPath;
}

function seedSubjectQuestions(
  dbPath: string,
  level: ExamLevel,
  subject: SubjectCode,
  count: number
) {
  const db = getDb(dbPath);
  const rows = Array.from({ length: count }, (_, idx) => ({
    level,
    subject,
    questionText: `[${level}:${subject}] Pertanyaan ${idx + 1}`,
    optionA: `Pilihan A-${idx + 1}`,
    optionB: `Pilihan B-${idx + 1}`,
    optionC: `Pilihan C-${idx + 1}`,
    optionD: `Pilihan D-${idx + 1}`,
    correctOption: OPTION_KEYS[idx % OPTION_KEYS.length],
  }));
  db.insert(questions).values(rows).run();
}

function seedFullBank(dbPath: string, level: ExamLevel, countPerSubject = 12) {
  for (const subject of SUBJECTS) {
    seedSubjectQuestions(dbPath, level, subject, countPerSubject);
  }
}

function createActiveToken(dbPath: string, code = "SMP-TES-01", level: ExamLevel = "SMP") {
  const db = getDb(dbPath);
  return db
    .insert(examTokens)
    .values({
      code,
      label: "Gelombang 1",
      level,
      durationMinutes: 90,
      questionsPerSubject: 10,
      isActive: true,
      expiresAt: null,
    })
    .returning()
    .get();
}

function buildJsonRequest(
  url: string,
  method: "POST" | "GET",
  body?: unknown,
  headers: Record<string, string> = {},
  cookieValue?: string
): NextRequest {
  const reqHeaders = new Headers(headers);
  if (body !== undefined) {
    reqHeaders.set("content-type", "application/json");
  }
  if (cookieValue) {
    reqHeaders.set("cookie", `${STUDENT_COOKIE_NAME}=${cookieValue}`);
  }
  return new NextRequest(url, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

beforeEach(() => {
  originalDbPath = process.env.DATABASE_PATH;
  originalTrustProxy = process.env.TRUST_PROXY;
  resetAllRateLimitsForTests();
});

afterEach(() => {
  resetAllRateLimitsForTests();
  if (originalDbPath === undefined) {
    delete process.env.DATABASE_PATH;
  } else {
    process.env.DATABASE_PATH = originalDbPath;
  }
  if (originalTrustProxy === undefined) {
    delete process.env.TRUST_PROXY;
  } else {
    process.env.TRUST_PROXY = originalTrustProxy;
  }
  for (const item of createdDbs.splice(0)) {
    closeDb(item.dbPath);
    fs.rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("student exam APIs & privacy guarantees", () => {
  it("enforces IP whitelist (403), validates join payload, sets signed cookie, and requires resume code (409) without cookie", async () => {
    process.env.TRUST_PROXY = "true";
    const dbPath = setupTestDb();
    seedFullBank(dbPath, "SMP", 12);
    createActiveToken(dbPath, "MUMTAZ-SMP", "SMP");

    const db = getDb(dbPath);
    db.insert(appSettings)
      .values({ key: "allowedIpPrefixes", value: "10.50." })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: "10.50." },
      })
      .run();

    // 1. Blocked IP -> 403
    const blockedRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Aisyah Putri",
          originSchool: "SDIT Al-Hikmah",
          tokenCode: "MUMTAZ-SMP",
        },
        { "x-real-ip": "192.168.1.25" }
      )
    );
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.cookies.get(STUDENT_COOKIE_NAME)).toBeUndefined();

    // 2. Invalid Zod payload -> 400
    const invalidRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SD",
          studentName: "   ",
          originSchool: "SDN 1",
          tokenCode: "MUMTAZ-SMP",
        },
        { "x-real-ip": "10.50.1.12" }
      )
    );
    expect(invalidRes.status).toBe(400);

    // 3. Allowed IP -> 200 and sets signed student cookie
    const joinRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Aisyah Putri",
          originSchool: "SDIT Al-Hikmah",
          tokenCode: "MUMTAZ-SMP",
        },
        { "x-real-ip": "10.50.1.12", "user-agent": "vitest-agent" }
      )
    );
    expect(joinRes.status).toBe(200);
    const joinJson = await joinRes.json();
    expect(joinJson).toMatchObject({
      ok: true,
      resumed: false,
    });
    expect(joinJson.resumeCode).toMatch(/^\d{4}$/);
    expect(joinJson.sessionSecret).toBeUndefined();

    const studentCookie = joinRes.cookies.get(STUDENT_COOKIE_NAME);
    expect(studentCookie?.value).toBeTruthy();
    expect(studentCookie?.httpOnly).toBe(true);
    expect(studentCookie?.sameSite).toBe("lax");
    expect(studentCookie?.path).toBe("/");

    // 4. Re-join from another device without cookie -> 409 RESUME_CODE_REQUIRED & no cookie set
    const conflictRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Aisyah Putri",
          originSchool: "SDIT Al-Hikmah",
          tokenCode: "MUMTAZ-SMP",
        },
        { "x-real-ip": "10.50.1.99" }
      )
    );
    expect(conflictRes.status).toBe(409);
    const conflictJson = await conflictRes.json();
    expect(conflictJson).toMatchObject({
      ok: false,
      code: "RESUME_CODE_REQUIRED",
    });
    expect(conflictRes.cookies.get(STUDENT_COOKIE_NAME)).toBeUndefined();

    // 5. Re-join with 4-digit resumeCode -> 200 resumed: true with new cookie
    const resumeRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Aisyah Putri",
          originSchool: "SDIT Al-Hikmah",
          tokenCode: "MUMTAZ-SMP",
          resumeCode: joinJson.resumeCode,
        },
        { "x-real-ip": "10.50.1.99" }
      )
    );
    expect(resumeRes.status).toBe(200);
    const resumeJson = await resumeRes.json();
    expect(resumeJson).toMatchObject({
      ok: true,
      resumed: true,
      resumeCode: joinJson.resumeCode,
    });
    expect(resumeRes.cookies.get(STUDENT_COOKIE_NAME)?.value).toBeTruthy();
  });

  it("never leaks answer keys or scores in /api/exam/state and returns only { ok: true, status: SUBMITTED } on /api/exam/submit while storing score in DB", async () => {
    const dbPath = setupTestDb();
    seedFullBank(dbPath, "SMA", 12);
    createActiveToken(dbPath, "SMA-PRIVACY", "SMA");

    // Rejects unauthenticated or admin-role cookie
    const unauthState = await stateGet(
      buildJsonRequest("http://localhost/api/exam/state", "GET")
    );
    expect(unauthState.status).toBe(401);

    const adminLikeToken = signToken(
      { adminId: 1, username: "admin", role: "admin" },
      getEnv().sessionSecret,
      3600
    );
    const wrongRoleReq = new NextRequest("http://localhost/api/exam/state", {
      method: "GET",
      headers: {
        cookie: `${STUDENT_COOKIE_NAME}=${adminLikeToken}; ${ADMIN_COOKIE_NAME}=${adminLikeToken}`,
      },
    });
    expect((await stateGet(wrongRoleReq)).status).toBe(401);

    // Join exam
    const joinRes = await joinPost(
      buildJsonRequest("http://localhost/api/exam/join", "POST", {
        level: "SMA",
        studentName: "Muhammad Rizki",
        originSchool: "SMPN 2 Jombang",
        tokenCode: "SMA-PRIVACY",
      })
    );
    expect(joinRes.status).toBe(200);
    const cookieVal = joinRes.cookies.get(STUDENT_COOKIE_NAME)!.value;

    // Fetch state and assert privacy
    const stateRes = await stateGet(
      buildJsonRequest("http://localhost/api/exam/state", "GET", undefined, {}, cookieVal)
    );
    expect(stateRes.status).toBe(200);
    const stateJson = await stateRes.json();
    expect(stateJson.status).toBe("IN_PROGRESS");
    expect(stateJson.questions).toHaveLength(50);

    const rawStateText = JSON.stringify(stateJson);
    for (const forbidden of FORBIDDEN_PRIVACY_KEYS) {
      expect(rawStateText).not.toContain(`"${forbidden}"`);
    }

    // Answer question orderIndex 0 correctly and orderIndex 1..9
    const db = getDb(dbPath);
    const sessionRow = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.studentName, "Muhammad Rizki"))
      .get()!;
    const sqRows = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, sessionRow.id))
      .all();

    // Save answer for orderIndex 0 (verify 0-based index works!)
    const firstSq = sqRows.find((r) => r.orderIndex === 0)!;
    const saveZeroRes = await answerPost(
      buildJsonRequest(
        "http://localhost/api/exam/answer",
        "POST",
        { orderIndex: 0, selectedOption: firstSq.correctOptionSnapshot },
        {},
        cookieVal
      )
    );
    expect(saveZeroRes.status).toBe(200);
    expect(await saveZeroRes.json()).toMatchObject({ ok: true });

    // Invalid answer payload -> 400
    const badAnswerRes = await answerPost(
      buildJsonRequest(
        "http://localhost/api/exam/answer",
        "POST",
        { orderIndex: -1, selectedOption: "E" },
        {},
        cookieVal
      )
    );
    expect(badAnswerRes.status).toBe(400);

    // Record a violation -> 200
    const badViolationRes = await violationPost(
      buildJsonRequest(
        "http://localhost/api/exam/violation",
        "POST",
        { type: "UNKNOWN_TYPE" },
        {},
        cookieVal
      )
    );
    expect(badViolationRes.status).toBe(400);

    const violationRes = await violationPost(
      buildJsonRequest(
        "http://localhost/api/exam/violation",
        "POST",
        { type: "TAB_SWITCH", detail: "visibilitychange hidden" },
        {},
        cookieVal
      )
    );
    expect(violationRes.status).toBe(200);
    expect(await violationRes.json()).toMatchObject({
      ok: true,
      violationCount: 1,
      lockedUntil: null,
      debounced: false,
    });

    // Submit exam -> ONLY { ok: true, status: "SUBMITTED" }, clears cookie, stores scores in DB
    const submitRes = await submitPost(
      buildJsonRequest("http://localhost/api/exam/submit", "POST", {}, {}, cookieVal)
    );
    expect(submitRes.status).toBe(200);
    const submitJson = await submitRes.json();
    expect(submitJson).toEqual({
      ok: true,
      status: "SUBMITTED",
    });

    const clearedCookie = submitRes.cookies.get(STUDENT_COOKIE_NAME);
    expect(clearedCookie?.value).toBe("");
    expect(clearedCookie?.maxAge).toBe(0);

    const updatedSession = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, sessionRow.id))
      .get()!;
    expect(updatedSession.status).toBe("SUBMITTED");
    expect(updatedSession.correctCount).toBe(1);
    expect(updatedSession.totalScore).toBe(2); // 1/50 * 100 = 2
    expect(updatedSession.subjectScoresJson).toBeTruthy();

    // Subsequent GET /api/exam/state with old cookie returns { ok: false, status: "SUBMITTED" } without scores
    const postSubmitStateRes = await stateGet(
      buildJsonRequest("http://localhost/api/exam/state", "GET", undefined, {}, cookieVal)
    );
    const postSubmitJson = await postSubmitStateRes.json();
    expect(postSubmitJson).toEqual({
      ok: false,
      status: "SUBMITTED",
    });
  });

  it("rate-limits brute-force 4-digit resumeCode attempts on /api/exam/join", async () => {
    process.env.TRUST_PROXY = "true";
    const dbPath = setupTestDb();
    seedFullBank(dbPath, "SMP", 12);
    createActiveToken(dbPath, "SMP-RATE", "SMP");

    const joinRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Siti Nurhaliza",
          originSchool: "SDN 3",
          tokenCode: "SMP-RATE",
        },
        { "x-real-ip": "10.20.30.40" }
      )
    );
    expect(joinRes.status).toBe(200);
    const { resumeCode } = (await joinRes.json()) as { resumeCode: string };
    const wrongCode = resumeCode === "0000" ? "9999" : "0000";

    // 5 failed resume attempts -> 401 INVALID_RESUME_CODE
    for (let i = 0; i < 5; i += 1) {
      const attemptRes = await joinPost(
        buildJsonRequest(
          "http://localhost/api/exam/join",
          "POST",
          {
            level: "SMP",
            studentName: "Siti Nurhaliza",
            originSchool: "SDN 3",
            tokenCode: "SMP-RATE",
            resumeCode: wrongCode,
          },
          { "x-real-ip": "10.20.30.41" }
        )
      );
      expect(attemptRes.status).toBe(401);
    }

    // 6th attempt -> 429 RATE_LIMITED with Retry-After header
    const throttledRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Siti Nurhaliza",
          originSchool: "SDN 3",
          tokenCode: "SMP-RATE",
          resumeCode,
        },
        { "x-real-ip": "10.20.30.41" }
      )
    );
    expect(throttledRes.status).toBe(429);
    expect(throttledRes.headers.get("retry-after")).toBeTruthy();
    expect(await throttledRes.json()).toMatchObject({
      ok: false,
      code: "RATE_LIMITED",
    });

    // Different client IP can still resume with the valid code
    const validOtherIpRes = await joinPost(
      buildJsonRequest(
        "http://localhost/api/exam/join",
        "POST",
        {
          level: "SMP",
          studentName: "Siti Nurhaliza",
          originSchool: "SDN 3",
          tokenCode: "SMP-RATE",
          resumeCode,
        },
        { "x-real-ip": "10.20.30.42" }
      )
    );
    expect(validOtherIpRes.status).toBe(200);
    expect(await validOtherIpRes.json()).toMatchObject({ ok: true, resumed: true });
  });
});
