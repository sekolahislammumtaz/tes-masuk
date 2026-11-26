import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { closeDb, ensureDatabaseInitialized, getDb } from "@/db";
import { examSessions, examTokens, questions, sessionQuestions, violationLogs } from "@/db/schema";
import {
  OPTION_KEYS,
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type OptionKey,
  type SubjectCode,
} from "@/lib/constants";
import {
  archiveAndReplaceSubjectQuestions,
  getStudentExamState,
  getTokenReadiness,
  joinOrResumeExam,
  normalizeIdentity,
  recordStudentViolation,
  resetSessionDeviceLock,
  saveStudentAnswer,
  submitStudentExam,
} from "@/lib/exam-engine";

const createdDbs: Array<{ dir: string; dbPath: string }> = [];

function createTestDbPath(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-exam-"));
  const dbPath = path.join(tmpDir, "test.db");
  createdDbs.push({ dir: tmpDir, dbPath });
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
  const rows = Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const correctOption = OPTION_KEYS[idx % OPTION_KEYS.length];
    return {
      level,
      subject,
      questionText: `[${level}:${subject}] Soal nomor ${num}`,
      optionA: `Opsi A soal ${num} (${subject})`,
      optionB: `Opsi B soal ${num} (${subject})`,
      optionC: `Opsi C soal ${num} (${subject})`,
      optionD: `Opsi D soal ${num} (${subject})`,
      correctOption,
    };
  });
  return db.insert(questions).values(rows).returning().all();
}

function seedFullBank(dbPath: string, level: ExamLevel, countPerSubject = 25) {
  const inserted = new Map<SubjectCode, ReturnType<typeof seedSubjectQuestions>>();
  for (const subject of SUBJECTS) {
    inserted.set(subject, seedSubjectQuestions(dbPath, level, subject, countPerSubject));
  }
  return inserted;
}

function createToken(
  dbPath: string,
  overrides: Partial<typeof examTokens.$inferInsert> = {}
) {
  const db = getDb(dbPath);
  return db
    .insert(examTokens)
    .values({
      code: "MUMTAZ-SMP-01",
      label: "Gelombang 1 SMP",
      level: "SMP",
      durationMinutes: 90,
      questionsPerSubject: 10,
      isActive: true,
      expiresAt: null,
      ...overrides,
    })
    .returning()
    .get();
}

afterEach(() => {
  vi.useRealTimers();
  for (const item of createdDbs.splice(0)) {
    closeDb(item.dbPath);
    fs.rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("exam-engine", () => {
  it("normalizes student identities by trimming, collapsing whitespace, and lowercasing", () => {
    expect(normalizeIdentity("  Ahmad   Fauzi \t\n Putra ")).toBe("ahmad fauzi putra");
    expect(normalizeIdentity("SDN  01   Jombang")).toBe("sdn 01 jombang");
  });

  it("checks token readiness and validates token, level, and bank completeness on join", () => {
    const dbPath = createTestDbPath();

    // Seed 10 for 4 subjects and only 9 for AGAMA_ISLAM
    for (const subject of SUBJECTS) {
      seedSubjectQuestions(dbPath, "SMP", subject, subject === "AGAMA_ISLAM" ? 9 : 10);
    }

    const partialReadiness = getTokenReadiness("SMP", 10, dbPath);
    expect(partialReadiness.ready).toBe(false);
    expect(partialReadiness.counts.MATEMATIKA).toBe(10);
    expect(partialReadiness.counts.AGAMA_ISLAM).toBe(9);

    createToken(dbPath, { code: "SMP-2026", level: "SMP", isActive: true });
    createToken(dbPath, { code: "SMP-INACTIVE", level: "SMP", isActive: false });
    createToken(dbPath, {
      code: "SMP-EXPIRED",
      level: "SMP",
      isActive: true,
      expiresAt: Date.now() - 1000,
    });

    expect(
      joinOrResumeExam(
        {
          level: "SMP",
          studentName: "Budi",
          originSchool: "SDN 1",
          tokenCode: "NOT-EXIST",
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "INVALID_TOKEN" });

    expect(
      joinOrResumeExam(
        {
          level: "SMP",
          studentName: "Budi",
          originSchool: "SDN 1",
          tokenCode: "SMP-INACTIVE",
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "TOKEN_INACTIVE" });

    expect(
      joinOrResumeExam(
        {
          level: "SMP",
          studentName: "Budi",
          originSchool: "SDN 1",
          tokenCode: "SMP-EXPIRED",
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "TOKEN_INACTIVE" });

    expect(
      joinOrResumeExam(
        {
          level: "SMA",
          studentName: "Budi",
          originSchool: "SMPN 1",
          tokenCode: "SMP-2026",
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "LEVEL_MISMATCH" });

    expect(
      joinOrResumeExam(
        {
          level: "SMP",
          studentName: "Budi",
          originSchool: "SDN 1",
          tokenCode: "SMP-2026",
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "BANK_INCOMPLETE" });

    // Top up AGAMA_ISLAM to 10
    seedSubjectQuestions(dbPath, "SMP", "AGAMA_ISLAM", 1);
    const fullReadiness = getTokenReadiness("SMP", 10, dbPath);
    expect(fullReadiness.ready).toBe(true);
    expect(fullReadiness.counts.AGAMA_ISLAM).toBe(10);
  });

  it("picks 10 random questions per subject (50 total), shuffles options A-D accurately, and hides answer keys from student state", () => {
    const dbPath = createTestDbPath();
    seedFullBank(dbPath, "SMP", 25);
    createToken(dbPath, { code: "SMP-JOIN", level: "SMP", questionsPerSubject: 10 });

    const joinRes = joinOrResumeExam(
      {
        level: "SMP",
        studentName: "Siti Aminah",
        originSchool: "SDIT Mumtaz",
        tokenCode: "smp-join",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      dbPath
    );

    expect(joinRes.ok).toBe(true);
    if (!joinRes.ok) return;

    expect(joinRes.resumed).toBe(false);
    expect(joinRes.resumeCode).toMatch(/^\d{4}$/);
    expect(joinRes.sessionSecret.length).toBeGreaterThanOrEqual(32);

    const state = getStudentExamState(joinRes.sessionId, joinRes.sessionSecret, dbPath);
    expect(state).not.toBeNull();
    if (!state) return;

    expect(state.questions).toHaveLength(50);
    expect(state.level).toBe("SMP");
    expect(state.status).toBe("IN_PROGRESS");

    // Verify 10 per subject and zero answer-key or score fields leaked
    const perSubjectCounts: Record<string, number> = {};
    for (const q of state.questions) {
      perSubjectCounts[q.subject] = (perSubjectCounts[q.subject] ?? 0) + 1;
      expect(q.subjectLabel).toBe(SUBJECT_LABELS[q.subject]);
      expect(q.options.map((o) => o.key)).toEqual(["A", "B", "C", "D"]);
      expect(q.selectedOption).toBeNull();

      const rawKeys = Object.keys(q);
      expect(rawKeys).not.toContain("correctOption");
      expect(rawKeys).not.toContain("correctOptionSnapshot");
      expect(rawKeys).not.toContain("isCorrect");
    }

    for (const subject of SUBJECTS) {
      expect(perSubjectCounts[subject]).toBe(10);
    }

    const stateKeys = Object.keys(state);
    expect(stateKeys).not.toContain("totalScore");
    expect(stateKeys).not.toContain("correctCount");
    expect(stateKeys).not.toContain("subjectScores");

    // Verify option shuffling mapped correctOptionSnapshot to the exact original answer text
    const db = getDb(dbPath);
    const sqRows = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, joinRes.sessionId))
      .all();

    expect(sqRows).toHaveLength(50);
    const uniqueQuestionIds = new Set(sqRows.map((r) => r.questionId));
    expect(uniqueQuestionIds.size).toBe(50);

    let nonIdentityOrderCount = 0;
    for (const sq of sqRows) {
      const orig = db
        .select()
        .from(questions)
        .where(eq(questions.id, sq.questionId!))
        .get()!;
      const origTextByKey: Record<OptionKey, string> = {
        A: orig.optionA,
        B: orig.optionB,
        C: orig.optionC,
        D: orig.optionD,
      };
      const expectedCorrectText = origTextByKey[orig.correctOption];
      const snapshotOptions = JSON.parse(sq.optionsSnapshotJson) as Array<{
        key: OptionKey;
        text: string;
      }>;
      const mappedCorrectOption = snapshotOptions.find(
        (opt) => opt.key === sq.correctOptionSnapshot
      );
      expect(mappedCorrectOption?.text).toBe(expectedCorrectText);

      const orderArr = JSON.parse(sq.optionOrderJson) as OptionKey[];
      if (orderArr.join(",") !== "A,B,C,D") {
        nonIdentityOrderCount += 1;
      }
    }
    // Across 50 questions with 24 permutations each, probability of all 50 being A,B,C,D is (1/24)^50
    expect(nonIdentityOrderCount).toBeGreaterThan(0);

    // Unauthorized secret returns null
    expect(getStudentExamState(joinRes.sessionId, "wrong-secret", dbPath)).toBeNull();
  });

  it("applies 1500ms violation debounce, locks for 60s at 3rd and 6th violations, and blocks saveStudentAnswer while locked", () => {
    vi.useFakeTimers();
    const baseTime = new Date("2026-11-26T08:00:00.000Z").getTime();
    vi.setSystemTime(baseTime);

    const dbPath = createTestDbPath();
    seedFullBank(dbPath, "SMP", 15);
    createToken(dbPath, { code: "SMP-LOCK", level: "SMP" });

    const joinRes = joinOrResumeExam(
      {
        level: "SMP",
        studentName: "Rizky",
        originSchool: "SDN 2",
        tokenCode: "SMP-LOCK",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      dbPath
    );
    expect(joinRes.ok).toBe(true);
    if (!joinRes.ok) return;

    // Violation 1
    const v1 = recordStudentViolation(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        type: "TAB_SWITCH",
      },
      dbPath
    );
    expect(v1).toEqual({
      ok: true,
      violationCount: 1,
      lockedUntil: null,
      violationsPerLock: 3,
      debounced: false,
    });

    // Quick follow-up within 1500ms -> debounced
    vi.setSystemTime(baseTime + 800);
    const v1Debounced = recordStudentViolation(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        type: "WINDOW_BLUR",
      },
      dbPath
    );
    expect(v1Debounced).toEqual({
      ok: true,
      violationCount: 1,
      lockedUntil: null,
      violationsPerLock: 3,
      debounced: true,
    });

    // Violation 2 after >= 1500ms from v1
    vi.setSystemTime(baseTime + 2000);
    const v2 = recordStudentViolation(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        type: "EXIT_FULLSCREEN",
      },
      dbPath
    );
    expect(v2).toMatchObject({
      ok: true,
      violationCount: 2,
      lockedUntil: null,
      debounced: false,
    });

    // Violation 3 -> locks for 60_000ms
    const v3Time = baseTime + 4000;
    vi.setSystemTime(v3Time);
    const v3 = recordStudentViolation(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        type: "TAB_SWITCH",
      },
      dbPath
    );
    expect(v3).toEqual({
      ok: true,
      violationCount: 3,
      lockedUntil: v3Time + 60_000,
      violationsPerLock: 3,
      debounced: false,
    });

    // While locked (even > 2s after lock-triggering violation), violations are ignored
    vi.setSystemTime(v3Time + 10_000);
    const duringLock = recordStudentViolation(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        type: "DEVTOOLS",
      },
      dbPath
    );
    expect(duringLock).toEqual({
      ok: true,
      violationCount: 3,
      lockedUntil: v3Time + 60_000,
      violationsPerLock: 3,
      debounced: true,
    });
    const logsWhileLocked = getDb(dbPath)
      .select()
      .from(violationLogs)
      .where(eq(violationLogs.sessionId, joinRes.sessionId))
      .all();
    expect(logsWhileLocked).toHaveLength(3);

    // While locked, saveStudentAnswer rejects with LOCKED
    vi.setSystemTime(v3Time + 30_000);
    const lockedSave = saveStudentAnswer(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        orderIndex: 0,
        selectedOption: "A",
      },
      dbPath
    );
    expect(lockedSave).toEqual({
      ok: false,
      code: "LOCKED",
      lockedUntil: v3Time + 60_000,
    });

    // Once lock expires (60s passed), saveStudentAnswer succeeds
    vi.setSystemTime(v3Time + 60_000);
    const unlockedSave = saveStudentAnswer(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        orderIndex: 0,
        selectedOption: "A",
      },
      dbPath
    );
    expect(unlockedSave).toEqual({
      ok: true,
      savedAt: v3Time + 60_000,
    });

    // Violations 4, 5, 6 -> 6th locks again for 60_000ms
    vi.setSystemTime(v3Time + 62_000);
    expect(
      recordStudentViolation(
        {
          sessionId: joinRes.sessionId,
          sessionSecret: joinRes.sessionSecret,
          type: "DEVTOOLS",
        },
        dbPath
      )
    ).toMatchObject({ ok: true, violationCount: 4, lockedUntil: null });

    vi.setSystemTime(v3Time + 64_000);
    expect(
      recordStudentViolation(
        {
          sessionId: joinRes.sessionId,
          sessionSecret: joinRes.sessionSecret,
          type: "SPLIT_SCREEN",
        },
        dbPath
      )
    ).toMatchObject({ ok: true, violationCount: 5, lockedUntil: null });

    const v6Time = v3Time + 66_000;
    vi.setSystemTime(v6Time);
    expect(
      recordStudentViolation(
        {
          sessionId: joinRes.sessionId,
          sessionSecret: joinRes.sessionSecret,
          type: "SHORTCUT_BLOCKED",
        },
        dbPath
      )
    ).toEqual({
      ok: true,
      violationCount: 6,
      lockedUntil: v6Time + 60_000,
      violationsPerLock: 3,
      debounced: false,
    });
  });

  it("handles resume flow with matching secret, resumeCode rotation, and admin resetSessionDeviceLock", () => {
    const dbPath = createTestDbPath();
    seedFullBank(dbPath, "SMA", 12);
    createToken(dbPath, { code: "SMA-RESUME", level: "SMA" });

    const initialJoin = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "Dewi Lestari",
        originSchool: "SMPN 3 Bandung",
        tokenCode: "SMA-RESUME",
        ipAddress: "10.0.0.1",
        userAgent: "Browser-A",
      },
      dbPath
    );
    expect(initialJoin.ok).toBe(true);
    if (!initialJoin.ok) return;

    // 1. Matching sessionSecret resumes directly (even with varied spacing/casing)
    const directResume = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "  dewi   lestari ",
        originSchool: "smpn 3   BANDUNG",
        tokenCode: "SMA-RESUME",
        currentSessionSecret: initialJoin.sessionSecret,
        ipAddress: "10.0.0.1",
        userAgent: "Browser-A",
      },
      dbPath
    );
    expect(directResume).toEqual({
      ok: true,
      sessionId: initialJoin.sessionId,
      sessionSecret: initialJoin.sessionSecret,
      resumeCode: initialJoin.resumeCode,
      resumed: true,
    });

    // 2. Missing cookie -> RESUME_CODE_REQUIRED
    const missingCookie = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "Dewi Lestari",
        originSchool: "SMPN 3 Bandung",
        tokenCode: "SMA-RESUME",
        currentSessionSecret: null,
        ipAddress: "10.0.0.2",
        userAgent: "Browser-B",
      },
      dbPath
    );
    expect(missingCookie).toMatchObject({ ok: false, code: "RESUME_CODE_REQUIRED" });

    // 3. Wrong resumeCode -> INVALID_RESUME_CODE
    const wrongCode = initialJoin.resumeCode === "0000" ? "9999" : "0000";
    const badResume = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "Dewi Lestari",
        originSchool: "SMPN 3 Bandung",
        tokenCode: "SMA-RESUME",
        resumeCode: wrongCode,
        ipAddress: "10.0.0.2",
        userAgent: "Browser-B",
      },
      dbPath
    );
    expect(badResume).toMatchObject({ ok: false, code: "INVALID_RESUME_CODE" });

    // 4. Valid 4-digit resumeCode succeeds and rotates sessionSecret
    const rotatedResume = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "Dewi Lestari",
        originSchool: "SMPN 3 Bandung",
        tokenCode: "SMA-RESUME",
        resumeCode: initialJoin.resumeCode,
        ipAddress: "10.0.0.2",
        userAgent: "Browser-B",
      },
      dbPath
    );
    expect(rotatedResume.ok).toBe(true);
    if (!rotatedResume.ok) return;

    expect(rotatedResume.resumed).toBe(true);
    expect(rotatedResume.sessionId).toBe(initialJoin.sessionId);
    expect(rotatedResume.sessionSecret).not.toBe(initialJoin.sessionSecret);

    // Old secret is now unauthorized
    expect(getStudentExamState(initialJoin.sessionId, initialJoin.sessionSecret, dbPath)).toBeNull();
    expect(
      saveStudentAnswer(
        {
          sessionId: initialJoin.sessionId,
          sessionSecret: initialJoin.sessionSecret,
          orderIndex: 0,
          selectedOption: "A",
        },
        dbPath
      )
    ).toEqual({ ok: false, code: "UNAUTHORIZED" });

    // 5. Admin resetSessionDeviceLock allows resume without resumeCode
    expect(resetSessionDeviceLock(999999, dbPath)).toBe(false);
    expect(resetSessionDeviceLock(initialJoin.sessionId, dbPath)).toBe(true);

    const db = getDb(dbPath);
    const unlockedRow = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, initialJoin.sessionId))
      .get();
    expect(unlockedRow?.sessionSecret).toBeNull();
    expect(unlockedRow?.takeoverUnlocked).toBe(true);

    const takeoverResume = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "Dewi Lestari",
        originSchool: "SMPN 3 Bandung",
        tokenCode: "SMA-RESUME",
        ipAddress: "10.0.0.3",
        userAgent: "Browser-C",
      },
      dbPath
    );
    expect(takeoverResume.ok).toBe(true);
    if (!takeoverResume.ok) return;
    expect(takeoverResume.resumed).toBe(true);
    expect(takeoverResume.sessionSecret).not.toBe(rotatedResume.sessionSecret);

    // Subsequent re-join without cookie requires resumeCode again
    expect(
      joinOrResumeExam(
        {
          level: "SMA",
          studentName: "Dewi Lestari",
          originSchool: "SMPN 3 Bandung",
          tokenCode: "SMA-RESUME",
          ipAddress: "10.0.0.4",
          userAgent: "Browser-D",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "RESUME_CODE_REQUIRED" });
  });

  it("computes exact scores on submit, auto-finalizes on expiry, and blocks re-join after submission", () => {
    vi.useFakeTimers();
    const startTime = new Date("2026-11-26T09:00:00.000Z").getTime();
    vi.setSystemTime(startTime);

    const dbPath = createTestDbPath();
    seedFullBank(dbPath, "SMP", 12);
    createToken(dbPath, {
      code: "SMP-SCORE",
      level: "SMP",
      durationMinutes: 60,
      questionsPerSubject: 10,
    });

    const joinRes = joinOrResumeExam(
      {
        level: "SMP",
        studentName: "Fajar",
        originSchool: "SDN 5",
        tokenCode: "SMP-SCORE",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      dbPath
    );
    expect(joinRes.ok).toBe(true);
    if (!joinRes.ok) return;

    const db = getDb(dbPath);
    const sqRows = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, joinRes.sessionId))
      .all();

    // Answer all MATEMATIKA (10/10) correctly, 5/10 BAHASA_INDONESIA correctly, rest wrong/unanswered
    const expectedCorrectBySubject: Record<SubjectCode, number> = {
      MATEMATIKA: 10,
      BAHASA_INDONESIA: 5,
      BAHASA_INGGRIS: 0,
      IPAS: 0,
      AGAMA_ISLAM: 0,
    };

    for (const sq of sqRows) {
      if (sq.subject === "MATEMATIKA") {
        const res = saveStudentAnswer(
          {
            sessionId: joinRes.sessionId,
            sessionSecret: joinRes.sessionSecret,
            orderIndex: sq.orderIndex,
            selectedOption: sq.correctOptionSnapshot,
          },
          dbPath
        );
        expect(res.ok).toBe(true);
      } else if (sq.subject === "BAHASA_INDONESIA") {
        const subjectRows = sqRows.filter((r) => r.subject === "BAHASA_INDONESIA");
        const localIdx = subjectRows.findIndex((r) => r.orderIndex === sq.orderIndex);
        const wrongOption = OPTION_KEYS.find((k) => k !== sq.correctOptionSnapshot)!;
        const chosen = localIdx < 5 ? sq.correctOptionSnapshot : wrongOption;
        saveStudentAnswer(
          {
            sessionId: joinRes.sessionId,
            sessionSecret: joinRes.sessionSecret,
            orderIndex: sq.orderIndex,
            selectedOption: chosen,
          },
          dbPath
        );
      }
    }

    // Wrong secret cannot submit
    expect(
      submitStudentExam(
        { sessionId: joinRes.sessionId, sessionSecret: "bad-secret" },
        dbPath
      )
    ).toEqual({ ok: false, code: "UNAUTHORIZED" });

    const submitRes = submitStudentExam(
      { sessionId: joinRes.sessionId, sessionSecret: joinRes.sessionSecret },
      dbPath
    );
    expect(submitRes).toEqual({
      ok: true,
      status: "SUBMITTED",
      totalScore: 30, // 15 / 50 * 100
      correctCount: 15,
      totalQuestions: 50,
      subjectScores: {
        MATEMATIKA: { correct: expectedCorrectBySubject.MATEMATIKA, total: 10, score: 100 },
        BAHASA_INDONESIA: {
          correct: expectedCorrectBySubject.BAHASA_INDONESIA,
          total: 10,
          score: 50,
        },
        BAHASA_INGGRIS: { correct: 0, total: 10, score: 0 },
        IPAS: { correct: 0, total: 10, score: 0 },
        AGAMA_ISLAM: { correct: 0, total: 10, score: 0 },
      },
    });

    // Saving after submit fails with SUBMITTED
    expect(
      saveStudentAnswer(
        {
          sessionId: joinRes.sessionId,
          sessionSecret: joinRes.sessionSecret,
          orderIndex: 0,
          selectedOption: "A",
        },
        dbPath
      )
    ).toEqual({ ok: false, code: "SUBMITTED" });

    // Re-joining after submit fails with ALREADY_SUBMITTED
    expect(
      joinOrResumeExam(
        {
          level: "SMP",
          studentName: "Fajar",
          originSchool: "SDN 5",
          tokenCode: "SMP-SCORE",
          currentSessionSecret: joinRes.sessionSecret,
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
        dbPath
      )
    ).toMatchObject({ ok: false, code: "ALREADY_SUBMITTED" });

    // Also test auto-finalize via getStudentExamState when timer expires
    const join2 = joinOrResumeExam(
      {
        level: "SMP",
        studentName: "Gita",
        originSchool: "SDN 6",
        tokenCode: "SMP-SCORE",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      dbPath
    );
    expect(join2.ok).toBe(true);
    if (!join2.ok) return;

    vi.setSystemTime(startTime + 60 * 60_000 + 1000);
    const expiredState = getStudentExamState(join2.sessionId, join2.sessionSecret, dbPath);
    expect(expiredState?.status).toBe("SUBMITTED");
  });

  it("archives old questions cleanly on replace without breaking existing session snapshots or scores", () => {
    const dbPath = createTestDbPath();
    seedFullBank(dbPath, "SMP", 10);
    createToken(dbPath, { code: "SMP-SNAP", level: "SMP" });

    const joinRes = joinOrResumeExam(
      {
        level: "SMP",
        studentName: "Hendra",
        originSchool: "SDN 9",
        tokenCode: "SMP-SNAP",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      dbPath
    );
    expect(joinRes.ok).toBe(true);
    if (!joinRes.ok) return;

    const db = getDb(dbPath);
    const beforeQuestions = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, joinRes.sessionId))
      .all();
    const mathRowBefore = beforeQuestions.find((q) => q.subject === "MATEMATIKA")!;

    // Answer that math question correctly and submit
    saveStudentAnswer(
      {
        sessionId: joinRes.sessionId,
        sessionSecret: joinRes.sessionSecret,
        orderIndex: mathRowBefore.orderIndex,
        selectedOption: mathRowBefore.correctOptionSnapshot,
      },
      dbPath
    );
    const submitRes = submitStudentExam(
      { sessionId: joinRes.sessionId, sessionSecret: joinRes.sessionSecret },
      dbPath
    );
    expect(submitRes.ok).toBe(true);
    if (!submitRes.ok) return;
    expect(submitRes.totalScore).toBe(2); // 1/50 * 100

    // Replace all MATEMATIKA questions with completely new text
    const replaceRes = archiveAndReplaceSubjectQuestions(
      {
        level: "SMP",
        subject: "MATEMATIKA",
        mode: "replace",
        newQuestions: Array.from({ length: 10 }, (_, idx) => ({
          questionText: `Soal Baru Matematika ${idx + 1}`,
          optionA: "Baru A",
          optionB: "Baru B",
          optionC: "Baru C",
          optionD: "Baru D",
          correctOption: "A",
        })),
      },
      dbPath
    );
    expect(replaceRes).toEqual({ insertedCount: 10, archivedCount: 10 });

    // Append mode keeps existing active questions
    const appendRes = archiveAndReplaceSubjectQuestions(
      {
        level: "SMP",
        subject: "MATEMATIKA",
        mode: "append",
        newQuestions: [
          {
            questionText: "Soal Tambahan Matematika 11",
            optionA: "T A",
            optionB: "T B",
            optionC: "T C",
            optionD: "T D",
            correctOption: "B",
          },
        ],
      },
      dbPath
    );
    expect(appendRes).toEqual({ insertedCount: 1, archivedCount: 0 });
    expect(getTokenReadiness("SMP", 11, dbPath).counts.MATEMATIKA).toBe(11);

    // Old session's snapshot text and totalScore remain intact
    const sessionRow = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, joinRes.sessionId))
      .get()!;
    expect(sessionRow.totalScore).toBe(2);

    const mathRowAfter = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.id, mathRowBefore.id))
      .get()!;
    expect(mathRowAfter.questionTextSnapshot).toBe(mathRowBefore.questionTextSnapshot);
    expect(mathRowAfter.questionTextSnapshot).not.toContain("Soal Baru");
  });
});
