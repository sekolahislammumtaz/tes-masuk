import crypto from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { ensureDatabaseInitialized, getDb, getSqlite } from "@/db";
import {
  appSettings,
  examSessions,
  examTokens,
  questions,
  sessionQuestions,
  violationLogs,
} from "@/db/schema";
import {
  DEFAULT_LOCK_DURATION_SECONDS,
  DEFAULT_VIOLATIONS_PER_LOCK,
  OPTION_KEYS,
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type OptionKey,
  type SubjectCode,
  type ViolationType,
} from "@/lib/constants";

const VIOLATION_DEBOUNCE_MS = 1500;

export type JoinExamErrorCode =
  | "INVALID_TOKEN"
  | "TOKEN_INACTIVE"
  | "LEVEL_MISMATCH"
  | "BANK_INCOMPLETE"
  | "ALREADY_SUBMITTED"
  | "RESUME_CODE_REQUIRED"
  | "INVALID_RESUME_CODE";

export type JoinExamResult =
  | {
      ok: true;
      sessionId: number;
      sessionSecret: string;
      resumeCode: string;
      resumed: boolean;
    }
  | {
      ok: false;
      code: JoinExamErrorCode;
      message: string;
    };

export interface StudentExamQuestionView {
  orderIndex: number;
  subject: SubjectCode;
  subjectLabel: string;
  questionText: string;
  options: Array<{ key: OptionKey; text: string }>;
  selectedOption: OptionKey | null;
}

export interface StudentExamState {
  sessionId: number;
  level: ExamLevel;
  studentName: string;
  originSchool: string;
  resumeCode: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  serverNow: number;
  startedAt: number;
  expiresAt: number;
  violationCount: number;
  violationsPerLock: number;
  lockDurationSeconds: number;
  lockedUntil: number | null;
  questions: StudentExamQuestionView[];
}

export type SaveAnswerResult =
  | { ok: true; savedAt: number }
  | {
      ok: false;
      code: "LOCKED" | "EXPIRED" | "SUBMITTED" | "UNAUTHORIZED" | "INVALID_QUESTION";
      lockedUntil?: number;
    };

export type RecordViolationResult =
  | {
      ok: true;
      violationCount: number;
      lockedUntil: number | null;
      violationsPerLock: number;
      debounced: boolean;
    }
  | { ok: false; code: "UNAUTHORIZED" | "SUBMITTED" };

export interface SubjectScoreSummary {
  correct: number;
  total: number;
  score: number;
}

export type SubmitExamResult =
  | {
      ok: true;
      status: "SUBMITTED";
      totalScore: number;
      correctCount: number;
      totalQuestions: number;
      subjectScores: Record<SubjectCode, SubjectScoreSummary>;
    }
  | { ok: false; code: "UNAUTHORIZED" | "NOT_FOUND" };

/** Normalizes student identity strings for consistent duplicate/resume matching. */
export function normalizeIdentity(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function collapseSpaces(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function hasValidSecret(
  storedSecret: string | null,
  providedSecret: string | null | undefined
): boolean {
  if (!storedSecret || !providedSecret) {
    return false;
  }
  return safeEqual(storedSecret, providedSecret);
}

function generateSessionSecret(): string {
  return crypto.randomBytes(32).toString("hex");
}

function generateResumeCode(): string {
  return String(crypto.randomInt(0, 10000)).padStart(4, "0");
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const temp = items[i];
    items[i] = items[j];
    items[j] = temp;
  }
  return items;
}

function runInImmediateTx<T>(
  dbPath: string | undefined,
  fn: (db: ReturnType<typeof getDb>) => T
): T {
  ensureDatabaseInitialized(dbPath);
  const sqlite = getSqlite(dbPath);
  const db = getDb(dbPath);
  // Acquire write lock upfront to prevent WAL read-then-write SQLITE_BUSY races.
  return sqlite.transaction(() => fn(db)).immediate();
}

function parsePositiveIntSetting(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function readSecuritySettings(db: ReturnType<typeof getDb>): {
  violationsPerLock: number;
  lockDurationSeconds: number;
} {
  const rows = db.select().from(appSettings).all();
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  return {
    violationsPerLock: parsePositiveIntSetting(
      byKey.get("violationsPerLock"),
      DEFAULT_VIOLATIONS_PER_LOCK
    ),
    lockDurationSeconds: parsePositiveIntSetting(
      byKey.get("lockDurationSeconds"),
      DEFAULT_LOCK_DURATION_SECONDS
    ),
  };
}

function createEmptySubjectScores(): Record<SubjectCode, SubjectScoreSummary> {
  return {
    MATEMATIKA: { correct: 0, total: 0, score: 0 },
    BAHASA_INDONESIA: { correct: 0, total: 0, score: 0 },
    BAHASA_INGGRIS: { correct: 0, total: 0, score: 0 },
    IPAS: { correct: 0, total: 0, score: 0 },
    AGAMA_ISLAM: { correct: 0, total: 0, score: 0 },
  };
}

function roundScore(correct: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.round((correct / total) * 10000) / 100;
}

function finalizeSessionTx(
  db: ReturnType<typeof getDb>,
  sessionId: number,
  now: number
): {
  status: "SUBMITTED";
  totalScore: number;
  correctCount: number;
  totalQuestions: number;
  subjectScores: Record<SubjectCode, SubjectScoreSummary>;
} {
  const sqRows = db
    .select()
    .from(sessionQuestions)
    .where(eq(sessionQuestions.sessionId, sessionId))
    .all();

  const subjectScores = createEmptySubjectScores();
  let correctCount = 0;

  for (const sq of sqRows) {
    const entry = subjectScores[sq.subject];
    entry.total += 1;
    const isCorrect =
      sq.selectedOption !== null && sq.selectedOption === sq.correctOptionSnapshot;
    if (isCorrect) {
      entry.correct += 1;
      correctCount += 1;
    }
  }

  for (const subject of SUBJECTS) {
    const entry = subjectScores[subject];
    entry.score = roundScore(entry.correct, entry.total);
  }

  const totalQuestions = sqRows.length;
  const totalScore = roundScore(correctCount, totalQuestions);

  db.update(examSessions)
    .set({
      status: "SUBMITTED",
      submittedAt: now,
      lockedUntil: null,
      totalScore,
      correctCount,
      subjectScoresJson: JSON.stringify(subjectScores),
    })
    .where(eq(examSessions.id, sessionId))
    .run();

  return {
    status: "SUBMITTED",
    totalScore,
    correctCount,
    totalQuestions,
    subjectScores,
  };
}

function parseOptionsSnapshot(rawJson: string): Array<{ key: OptionKey; text: string }> {
  const parsed = JSON.parse(rawJson) as Array<{ key: OptionKey; text: string }>;
  return parsed.map((item) => ({
    key: item.key,
    text: item.text,
  }));
}

/** Starts a new 5x10 randomized exam session or resumes an existing session for the same identity. */
export function joinOrResumeExam(
  input: {
    level: ExamLevel;
    studentName: string;
    originSchool: string;
    tokenCode: string;
    currentSessionSecret?: string | null;
    resumeCode?: string | null;
    ipAddress: string;
    userAgent: string;
  },
  dbPath?: string
): JoinExamResult {
  return runInImmediateTx(dbPath, (db) => {
    const now = Date.now();
    const trimmedCode = input.tokenCode.trim();
    if (!trimmedCode) {
      return {
        ok: false,
        code: "INVALID_TOKEN",
        message: "Token ujian tidak ditemukan.",
      };
    }

    const token = db
      .select()
      .from(examTokens)
      .where(sql`lower(${examTokens.code}) = lower(${trimmedCode})`)
      .get();

    if (!token) {
      return {
        ok: false,
        code: "INVALID_TOKEN",
        message: "Token ujian tidak ditemukan.",
      };
    }

    if (!token.isActive || (token.expiresAt !== null && token.expiresAt <= now)) {
      return {
        ok: false,
        code: "TOKEN_INACTIVE",
        message: "Token ujian tidak aktif atau sudah kedaluwarsa.",
      };
    }

    if (token.level !== input.level) {
      return {
        ok: false,
        code: "LEVEL_MISMATCH",
        message: "Jenjang yang dipilih tidak sesuai dengan token ujian.",
      };
    }

    const normalizedName = normalizeIdentity(input.studentName);
    const normalizedSchool = normalizeIdentity(input.originSchool);

    const existing = db
      .select()
      .from(examSessions)
      .where(
        and(
          eq(examSessions.tokenId, token.id),
          eq(examSessions.normalizedName, normalizedName),
          eq(examSessions.normalizedSchool, normalizedSchool)
        )
      )
      .get();

    if (existing) {
      if (existing.status === "SUBMITTED") {
        return {
          ok: false,
          code: "ALREADY_SUBMITTED",
          message: "Ujian untuk peserta ini sudah dikumpulkan.",
        };
      }

      if (now >= existing.expiresAt) {
        finalizeSessionTx(db, existing.id, now);
        return {
          ok: false,
          code: "ALREADY_SUBMITTED",
          message: "Waktu ujian untuk peserta ini sudah berakhir.",
        };
      }

      if (hasValidSecret(existing.sessionSecret, input.currentSessionSecret)) {
        db.update(examSessions)
          .set({
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
          })
          .where(eq(examSessions.id, existing.id))
          .run();

        return {
          ok: true,
          sessionId: existing.id,
          sessionSecret: existing.sessionSecret!,
          resumeCode: existing.resumeCode,
          resumed: true,
        };
      }

      if (existing.takeoverUnlocked) {
        const rotatedSecret = generateSessionSecret();
        db.update(examSessions)
          .set({
            sessionSecret: rotatedSecret,
            takeoverUnlocked: false,
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
          })
          .where(eq(examSessions.id, existing.id))
          .run();

        return {
          ok: true,
          sessionId: existing.id,
          sessionSecret: rotatedSecret,
          resumeCode: existing.resumeCode,
          resumed: true,
        };
      }

      const providedCode = input.resumeCode?.trim() ?? "";
      if (!providedCode) {
        return {
          ok: false,
          code: "RESUME_CODE_REQUIRED",
          message: "Sesi aktif di perangkat lain. Masukkan kode lanjut 4 digit.",
        };
      }

      if (!safeEqual(providedCode, existing.resumeCode)) {
        return {
          ok: false,
          code: "INVALID_RESUME_CODE",
          message: "Kode lanjut 4 digit tidak sesuai.",
        };
      }

      const rotatedSecret = generateSessionSecret();
      db.update(examSessions)
        .set({
          sessionSecret: rotatedSecret,
          takeoverUnlocked: false,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
        })
        .where(eq(examSessions.id, existing.id))
        .run();

      return {
        ok: true,
        sessionId: existing.id,
        sessionSecret: rotatedSecret,
        resumeCode: existing.resumeCode,
        resumed: true,
      };
    }

    // Select random active questions per subject before creating the session row.
    const requiredPerSubject = token.questionsPerSubject;
    const selectedBySubject: Array<typeof questions.$inferSelect> = [];

    for (const subject of SUBJECTS) {
      const pool = db
        .select()
        .from(questions)
        .where(
          and(
            eq(questions.level, token.level),
            eq(questions.subject, subject),
            eq(questions.isArchived, false)
          )
        )
        .all();

      if (pool.length < requiredPerSubject) {
        return {
          ok: false,
          code: "BANK_INCOMPLETE",
          message: `Bank soal ${SUBJECT_LABELS[subject]} (${token.level}) belum mencukupi (${pool.length}/${requiredPerSubject}).`,
        };
      }

      shuffleInPlace(pool);
      selectedBySubject.push(...pool.slice(0, requiredPerSubject));
    }

    const sessionSecret = generateSessionSecret();
    const resumeCode = generateResumeCode();
    const expiresAt = now + token.durationMinutes * 60_000;

    const insertedSession = db
      .insert(examSessions)
      .values({
        tokenId: token.id,
        level: token.level,
        studentName: collapseSpaces(input.studentName),
        originSchool: collapseSpaces(input.originSchool),
        normalizedName,
        normalizedSchool,
        resumeCode,
        sessionSecret,
        takeoverUnlocked: false,
        status: "IN_PROGRESS",
        startedAt: now,
        expiresAt,
        violationCount: 0,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      })
      .returning()
      .get();

    const snapshotRows = selectedBySubject.map((q, orderIndex) => {
      const originalByKey: Record<OptionKey, string> = {
        A: q.optionA,
        B: q.optionB,
        C: q.optionC,
        D: q.optionD,
      };
      const shuffledOriginalKeys = shuffleInPlace([...OPTION_KEYS]);
      const optionsSnapshot = OPTION_KEYS.map((displayKey, idx) => ({
        key: displayKey,
        text: originalByKey[shuffledOriginalKeys[idx]],
      }));
      const correctDisplayIdx = shuffledOriginalKeys.indexOf(q.correctOption);
      const correctOptionSnapshot = OPTION_KEYS[correctDisplayIdx];

      return {
        sessionId: insertedSession.id,
        questionId: q.id,
        subject: q.subject,
        orderIndex,
        questionTextSnapshot: q.questionText,
        optionsSnapshotJson: JSON.stringify(optionsSnapshot),
        correctOptionSnapshot,
        optionOrderJson: JSON.stringify(shuffledOriginalKeys),
      };
    });

    if (snapshotRows.length > 0) {
      db.insert(sessionQuestions).values(snapshotRows).run();
    }

    return {
      ok: true,
      sessionId: insertedSession.id,
      sessionSecret,
      resumeCode,
      resumed: false,
    };
  });
}

/** Returns student-safe exam state (without answer keys or scores), auto-finalizing on timeout. */
export function getStudentExamState(
  sessionId: number,
  sessionSecret: string,
  dbPath?: string
): StudentExamState | null {
  return runInImmediateTx(dbPath, (db) => {
    const session = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, sessionId))
      .get();

    if (!session || !hasValidSecret(session.sessionSecret, sessionSecret)) {
      return null;
    }

    const now = Date.now();
    let currentStatus = session.status;
    let currentLockedUntil =
      session.lockedUntil !== null && session.lockedUntil > now
        ? session.lockedUntil
        : null;

    if (currentStatus === "IN_PROGRESS" && now >= session.expiresAt) {
      finalizeSessionTx(db, session.id, now);
      currentStatus = "SUBMITTED";
      currentLockedUntil = null;
    }

    const settings = readSecuritySettings(db);
    const sqRows = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, session.id))
      .orderBy(asc(sessionQuestions.orderIndex))
      .all();

    const questionViews: StudentExamQuestionView[] = sqRows.map((row) => ({
      orderIndex: row.orderIndex,
      subject: row.subject,
      subjectLabel: SUBJECT_LABELS[row.subject],
      questionText: row.questionTextSnapshot,
      options: parseOptionsSnapshot(row.optionsSnapshotJson),
      selectedOption: row.selectedOption ?? null,
    }));

    return {
      sessionId: session.id,
      level: session.level,
      studentName: session.studentName,
      originSchool: session.originSchool,
      resumeCode: session.resumeCode,
      status: currentStatus,
      serverNow: now,
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
      violationCount: session.violationCount,
      violationsPerLock: settings.violationsPerLock,
      lockDurationSeconds: settings.lockDurationSeconds,
      lockedUntil: currentLockedUntil,
      questions: questionViews,
    };
  });
}

/** Saves a student's selected option if authorized, unlocked, active, and within exam time. */
export function saveStudentAnswer(
  input: {
    sessionId: number;
    sessionSecret: string;
    orderIndex: number;
    selectedOption: OptionKey;
  },
  dbPath?: string
): SaveAnswerResult {
  return runInImmediateTx(dbPath, (db) => {
    const session = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, input.sessionId))
      .get();

    if (!session || !hasValidSecret(session.sessionSecret, input.sessionSecret)) {
      return { ok: false, code: "UNAUTHORIZED" };
    }

    const now = Date.now();
    if (session.status === "SUBMITTED") {
      return { ok: false, code: "SUBMITTED" };
    }

    if (now >= session.expiresAt) {
      finalizeSessionTx(db, session.id, now);
      return { ok: false, code: "EXPIRED" };
    }

    if (session.lockedUntil !== null && session.lockedUntil > now) {
      return {
        ok: false,
        code: "LOCKED",
        lockedUntil: session.lockedUntil,
      };
    }

    if (!OPTION_KEYS.includes(input.selectedOption)) {
      return { ok: false, code: "INVALID_QUESTION" };
    }

    const questionRow = db
      .select()
      .from(sessionQuestions)
      .where(
        and(
          eq(sessionQuestions.sessionId, session.id),
          eq(sessionQuestions.orderIndex, input.orderIndex)
        )
      )
      .get();

    if (!questionRow) {
      return { ok: false, code: "INVALID_QUESTION" };
    }

    const isCorrect = input.selectedOption === questionRow.correctOptionSnapshot;
    db.update(sessionQuestions)
      .set({
        selectedOption: input.selectedOption,
        isCorrect,
        answeredAt: now,
      })
      .where(eq(sessionQuestions.id, questionRow.id))
      .run();

    return { ok: true, savedAt: now };
  });
}

/** Records a proctoring violation with 1.5s server debounce and auto-locks on every Nth offense. */
export function recordStudentViolation(
  input: {
    sessionId: number;
    sessionSecret: string;
    type: ViolationType;
    detail?: string;
  },
  dbPath?: string
): RecordViolationResult {
  return runInImmediateTx(dbPath, (db) => {
    const session = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, input.sessionId))
      .get();

    if (!session || !hasValidSecret(session.sessionSecret, input.sessionSecret)) {
      return { ok: false, code: "UNAUTHORIZED" };
    }

    const now = Date.now();
    if (session.status === "SUBMITTED") {
      return { ok: false, code: "SUBMITTED" };
    }

    if (now >= session.expiresAt) {
      finalizeSessionTx(db, session.id, now);
      return { ok: false, code: "SUBMITTED" };
    }

    const settings = readSecuritySettings(db);
    const activeLockUntil =
      session.lockedUntil !== null && session.lockedUntil > now
        ? session.lockedUntil
        : null;

    if (activeLockUntil !== null) {
      return {
        ok: true,
        violationCount: session.violationCount,
        lockedUntil: activeLockUntil,
        violationsPerLock: settings.violationsPerLock,
        debounced: true,
      };
    }

    const latestLog = db
      .select()
      .from(violationLogs)
      .where(eq(violationLogs.sessionId, session.id))
      .orderBy(desc(violationLogs.createdAt), desc(violationLogs.id))
      .limit(1)
      .get();

    if (latestLog && now - latestLog.createdAt < VIOLATION_DEBOUNCE_MS) {
      return {
        ok: true,
        violationCount: session.violationCount,
        lockedUntil: activeLockUntil,
        violationsPerLock: settings.violationsPerLock,
        debounced: true,
      };
    }

    db.insert(violationLogs)
      .values({
        sessionId: session.id,
        type: input.type,
        detail: input.detail ?? null,
        createdAt: now,
      })
      .run();

    const nextCount = session.violationCount + 1;
    const nextLockedUntil =
      nextCount % settings.violationsPerLock === 0
        ? now + settings.lockDurationSeconds * 1000
        : activeLockUntil;

    db.update(examSessions)
      .set({
        violationCount: nextCount,
        lockedUntil: nextLockedUntil,
      })
      .where(eq(examSessions.id, session.id))
      .run();

    return {
      ok: true,
      violationCount: nextCount,
      lockedUntil: nextLockedUntil,
      violationsPerLock: settings.violationsPerLock,
      debounced: false,
    };
  });
}

/** Finalizes an exam session and calculates total and per-subject scores. */
export function submitStudentExam(
  input: {
    sessionId: number;
    sessionSecret?: string;
    forceByAdmin?: boolean;
  },
  dbPath?: string
): SubmitExamResult {
  return runInImmediateTx(dbPath, (db) => {
    const session = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, input.sessionId))
      .get();

    if (!session) {
      return { ok: false, code: "NOT_FOUND" };
    }

    if (
      !input.forceByAdmin &&
      !hasValidSecret(session.sessionSecret, input.sessionSecret)
    ) {
      return { ok: false, code: "UNAUTHORIZED" };
    }

    if (
      session.status === "SUBMITTED" &&
      session.totalScore !== null &&
      session.correctCount !== null &&
      session.subjectScoresJson
    ) {
      const subjectScores = JSON.parse(
        session.subjectScoresJson
      ) as Record<SubjectCode, SubjectScoreSummary>;
      const totalQuestions = SUBJECTS.reduce(
        (sum, subject) => sum + (subjectScores[subject]?.total ?? 0),
        0
      );
      return {
        ok: true,
        status: "SUBMITTED",
        totalScore: session.totalScore,
        correctCount: session.correctCount,
        totalQuestions,
        subjectScores,
      };
    }

    const summary = finalizeSessionTx(db, session.id, Date.now());
    return {
      ok: true,
      ...summary,
    };
  });
}

/** Appends or soft-archives and replaces active questions for a given level and subject. */
export function archiveAndReplaceSubjectQuestions(
  input: {
    level: ExamLevel;
    subject: SubjectCode;
    newQuestions: Array<{
      questionText: string;
      optionA: string;
      optionB: string;
      optionC: string;
      optionD: string;
      correctOption: OptionKey;
    }>;
    mode: "append" | "replace";
  },
  dbPath?: string
): { insertedCount: number; archivedCount: number } {
  return runInImmediateTx(dbPath, (db) => {
    const now = Date.now();
    let archivedCount = 0;

    if (input.mode === "replace") {
      const updateResult = db
        .update(questions)
        .set({
          isArchived: true,
          updatedAt: now,
        })
        .where(
          and(
            eq(questions.level, input.level),
            eq(questions.subject, input.subject),
            eq(questions.isArchived, false)
          )
        )
        .run();
      archivedCount = updateResult.changes;
    }

    if (input.newQuestions.length > 0) {
      db.insert(questions)
        .values(
          input.newQuestions.map((q) => ({
            level: input.level,
            subject: input.subject,
            questionText: q.questionText,
            optionA: q.optionA,
            optionB: q.optionB,
            optionC: q.optionC,
            optionD: q.optionD,
            correctOption: q.correctOption,
            isArchived: false,
            createdAt: now,
            updatedAt: now,
          }))
        )
        .run();
    }

    return {
      insertedCount: input.newQuestions.length,
      archivedCount,
    };
  });
}

/** Returns active question counts per subject and whether all 5 meet `requiredPerSubject`. */
export function getTokenReadiness(
  level: ExamLevel,
  requiredPerSubject: number,
  dbPath?: string
): { ready: boolean; counts: Record<SubjectCode, number> } {
  ensureDatabaseInitialized(dbPath);
  const db = getDb(dbPath);

  const counts: Record<SubjectCode, number> = {
    MATEMATIKA: 0,
    BAHASA_INDONESIA: 0,
    BAHASA_INGGRIS: 0,
    IPAS: 0,
    AGAMA_ISLAM: 0,
  };

  const rows = db
    .select({
      subject: questions.subject,
      count: sql<number>`count(*)`,
    })
    .from(questions)
    .where(and(eq(questions.level, level), eq(questions.isArchived, false)))
    .groupBy(questions.subject)
    .all();

  for (const row of rows) {
    counts[row.subject] = Number(row.count);
  }

  const ready = SUBJECTS.every((subject) => counts[subject] >= requiredPerSubject);
  return { ready, counts };
}

/** Clears device binding on a session so the student can re-join once without a resume code. */
export function resetSessionDeviceLock(sessionId: number, dbPath?: string): boolean {
  return runInImmediateTx(dbPath, (db) => {
    const result = db
      .update(examSessions)
      .set({
        sessionSecret: null,
        takeoverUnlocked: true,
      })
      .where(eq(examSessions.id, sessionId))
      .run();

    return result.changes > 0;
  });
}
