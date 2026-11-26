import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";

const mockCookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const value = mockCookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
  }),
}));

import { closeDb, ensureDatabaseInitialized, getDb } from "@/db";
import { examSessions, examTokens, questions, sessionQuestions } from "@/db/schema";
import { ADMIN_COOKIE_NAME } from "@/lib/auth";
import { OPTION_KEYS, SUBJECTS, type ExamLevel, type SubjectCode } from "@/lib/constants";
import { joinOrResumeExam } from "@/lib/exam-engine";
import { toResultsCsv, type AdminResultRow } from "@/lib/csv";
import { resetAllRateLimitsForTests } from "@/lib/rate-limit";

import { POST as loginPost } from "@/app/api/admin/login/route";
import { POST as logoutPost } from "@/app/api/admin/logout/route";
import { GET as questionsGet, POST as questionsPost } from "@/app/api/admin/questions/route";
import {
  PATCH as questionPatch,
  DELETE as questionDelete,
} from "@/app/api/admin/questions/[id]/route";
import { POST as importDocxPost } from "@/app/api/admin/questions/import-docx/route";
import { GET as tokensGet, POST as tokensPost } from "@/app/api/admin/tokens/route";
import {
  PATCH as tokenPatch,
  DELETE as tokenDelete,
} from "@/app/api/admin/tokens/[id]/route";
import { GET as resultsGet } from "@/app/api/admin/results/route";
import { GET as resultDetailGet } from "@/app/api/admin/results/[id]/route";
import { GET as resultsExportGet } from "@/app/api/admin/results/export/route";
import { GET as monitorGet } from "@/app/api/admin/monitor/route";
import { POST as sessionActionPost } from "@/app/api/admin/sessions/[id]/action/route";
import { GET as settingsGet, PATCH as settingsPatch } from "@/app/api/admin/settings/route";

let originalDbPath: string | undefined;
let originalAdminPass: string | undefined;
let originalTrustProxy: string | undefined;
const createdDbs: Array<{ dir: string; dbPath: string }> = [];

function setupTestDb(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-admin-api-"));
  const dbPath = path.join(tmpDir, "test.db");
  createdDbs.push({ dir: tmpDir, dbPath });
  process.env.DATABASE_PATH = dbPath;
  process.env.ADMIN_PASSWORD = "test-admin-password-123";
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
    optionA: `Opsi A-${idx + 1}`,
    optionB: `Opsi B-${idx + 1}`,
    optionC: `Opsi C-${idx + 1}`,
    optionD: `Opsi D-${idx + 1}`,
    correctOption: OPTION_KEYS[idx % OPTION_KEYS.length],
  }));
  db.insert(questions).values(rows).run();
}

function seedFullBank(dbPath: string, level: ExamLevel, countPerSubject = 10) {
  for (const subject of SUBJECTS) {
    seedSubjectQuestions(dbPath, level, subject, countPerSubject);
  }
}

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): NextRequest {
  const headers = new Headers(extraHeaders);
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function loginAsAdmin(): Promise<string> {
  const res = await loginPost(
    jsonReq("http://localhost/api/admin/login", "POST", {
      username: "admin",
      password: "test-admin-password-123",
    })
  );
  expect(res.status).toBe(200);
  const cookie = res.cookies.get(ADMIN_COOKIE_NAME);
  expect(cookie?.value).toBeTruthy();
  mockCookieJar.set(ADMIN_COOKIE_NAME, cookie!.value);
  return cookie!.value;
}

async function buildMinimalDocxBuffer(paragraphs: string[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  const escapeXml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const bodyXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${escapeXml(p)}</w:t></w:r></w:p>`)
    .join("");
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyXml}</w:body>
</w:document>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

beforeEach(() => {
  originalDbPath = process.env.DATABASE_PATH;
  originalAdminPass = process.env.ADMIN_PASSWORD;
  originalTrustProxy = process.env.TRUST_PROXY;
  mockCookieJar.clear();
  resetAllRateLimitsForTests();
});

afterEach(() => {
  mockCookieJar.clear();
  resetAllRateLimitsForTests();
  if (originalDbPath === undefined) {
    delete process.env.DATABASE_PATH;
  } else {
    process.env.DATABASE_PATH = originalDbPath;
  }
  if (originalAdminPass === undefined) {
    delete process.env.ADMIN_PASSWORD;
  } else {
    process.env.ADMIN_PASSWORD = originalAdminPass;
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

describe("admin API routes, CSV export, DOCX import, and token guards", () => {
  it("returns 401 on unauthenticated requests to protected /api/admin/** routes and supports login/logout", async () => {
    setupTestDb();

    expect((await resultsGet(jsonReq("http://localhost/api/admin/results", "GET"))).status).toBe(
      401
    );
    expect(
      (await questionsGet(jsonReq("http://localhost/api/admin/questions", "GET"))).status
    ).toBe(401);
    expect((await tokensGet()).status).toBe(
      401
    );
    expect((await monitorGet(jsonReq("http://localhost/api/admin/monitor", "GET"))).status).toBe(
      401
    );
    expect(
      (await settingsGet()).status
    ).toBe(401);
    expect((await logoutPost()).status).toBe(401);

    // Wrong password -> 401
    const badLogin = await loginPost(
      jsonReq("http://localhost/api/admin/login", "POST", {
        username: "admin",
        password: "wrong-password",
      })
    );
    expect(badLogin.status).toBe(401);

    // Valid login -> 200 and sets HttpOnly cookie
    await loginAsAdmin();
    expect((await settingsGet()).status).toBe(
      200
    );

    // Logout clears cookie
    const outRes = await logoutPost();
    expect(outRes.status).toBe(200);
    expect(outRes.cookies.get(ADMIN_COOKIE_NAME)?.value).toBe("");
    expect(outRes.cookies.get(ADMIN_COOKIE_NAME)?.maxAge).toBe(0);
  });

  it("rate-limits /api/admin/login after 8 failed attempts per IP and clears on success", async () => {
    setupTestDb();
    process.env.TRUST_PROXY = "true";

    for (let i = 0; i < 8; i += 1) {
      const failRes = await loginPost(
        jsonReq(
          "http://localhost/api/admin/login",
          "POST",
          { username: "admin", password: "wrong-password" },
          { "x-real-ip": "203.0.113.10" }
        )
      );
      expect(failRes.status).toBe(401);
    }

    const throttledRes = await loginPost(
      jsonReq(
        "http://localhost/api/admin/login",
        "POST",
        { username: "admin", password: "test-admin-password-123" },
        { "x-real-ip": "203.0.113.10" }
      )
    );
    expect(throttledRes.status).toBe(429);
    expect(throttledRes.headers.get("retry-after")).toBeTruthy();
    expect(await throttledRes.json()).toMatchObject({
      ok: false,
      code: "RATE_LIMITED",
    });

    // Different client IP is unaffected and clears its own counter on success
    const otherIpFail = await loginPost(
      jsonReq(
        "http://localhost/api/admin/login",
        "POST",
        { username: "admin", password: "wrong-password" },
        { "x-real-ip": "203.0.113.11" }
      )
    );
    expect(otherIpFail.status).toBe(401);

    const otherIpSuccess = await loginPost(
      jsonReq(
        "http://localhost/api/admin/login",
        "POST",
        { username: "admin", password: "test-admin-password-123" },
        { "x-real-ip": "203.0.113.11" }
      )
    );
    expect(otherIpSuccess.status).toBe(200);
  });

  it("toResultsCsv prepends UTF-8 BOM, includes total + 5 subject columns, and neutralizes formula injection", () => {
    const rows: AdminResultRow[] = [
      {
        sessionId: 1,
        studentName: '=CMD("calc")',
        originSchool: "+SMP Negeri 1, \"Jombang\"",
        level: "SMA",
        tokenCode: "SMA-01",
        tokenLabel: "Gelombang 1",
        status: "SUBMITTED",
        startedAt: Date.UTC(2026, 10, 26, 1, 0, 0),
        submittedAt: Date.UTC(2026, 10, 26, 2, 0, 0),
        violationCount: 2,
        correctCount: 40,
        totalQuestions: 50,
        totalScore: 80,
        subjectScores: {
          MATEMATIKA: { correct: 8, total: 10, score: 80 },
          BAHASA_INDONESIA: { correct: 9, total: 10, score: 90 },
          BAHASA_INGGRIS: { correct: 7, total: 10, score: 70 },
          IPAS: { correct: 8, total: 10, score: 80 },
          AGAMA_ISLAM: { correct: 8, total: 10, score: 80 },
        },
      },
      {
        sessionId: 2,
        studentName: "@malicious",
        originSchool: "-SDN 2",
        level: "SMP",
        tokenCode: "SMP-01",
        tokenLabel: "Gelombang 1",
        status: "IN_PROGRESS",
        startedAt: Date.UTC(2026, 10, 26, 1, 5, 0),
        submittedAt: null,
        violationCount: 0,
        correctCount: null,
        totalQuestions: 50,
        totalScore: null,
        subjectScores: null,
      },
    ];

    const csv = toResultsCsv(rows);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);

    const header = lines[0];
    expect(header).toContain("Skor Total");
    expect(header).toContain("Matematika");
    expect(header).toContain("Bahasa Indonesia");
    expect(header).toContain("Bahasa Inggris");
    expect(header).toContain("IPAS");
    expect(header).toContain("Agama Islam");

    expect(lines[1]).toContain(`"'=CMD(""calc"")"`);
    expect(lines[1]).toContain(`"'+SMP Negeri 1, ""Jombang"""`);
    expect(lines[2]).toContain(`"'@malicious"`);
    expect(lines[2]).toContain(`"'-SDN 2"`);
  });

  it("handles DOCX import preview via real mammoth pipeline and commit in append and replace modes", async () => {
    const dbPath = setupTestDb();
    await loginAsAdmin();

    // Seed 2 existing active questions for SMP MATEMATIKA
    seedSubjectQuestions(dbPath, "SMP", "MATEMATIKA", 2);

    const docxBuffer = await buildMinimalDocxBuffer([
      "1. Berapa hasil dari 3 x 6 ?",
      "A. 15",
      "B. 16",
      "C.!7",
      "D.18",
      "Jawaban : D",
      "2. Hasil dari 10 + 5 adalah...",
      "A. 12",
      "B. 15",
      "C. 18",
      "D. 20",
      "Jawaban: B",
    ]);

    const formData = new FormData();
    formData.append("action", "preview");
    formData.append(
      "file",
      new File([new Uint8Array(docxBuffer)], "soal-mtk.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      })
    );

    const previewReq = new NextRequest("http://localhost/api/admin/questions/import-docx", {
      method: "POST",
      body: formData,
    });
    const previewRes = await importDocxPost(previewReq);
    expect(previewRes.status).toBe(200);
    const previewJson = await previewRes.json();
    expect(previewJson.ok).toBe(true);
    expect(previewJson.questions).toHaveLength(2);
    expect(previewJson.questions[0].optionD).toBe("18");
    expect(previewJson.questions[0].correctOption).toBe("D");

    // Commit in append mode -> 2 existing + 1 new = 3 active
    const appendRes = await importDocxPost(
      jsonReq("http://localhost/api/admin/questions/import-docx", "POST", {
        action: "commit",
        level: "SMP",
        subject: "MATEMATIKA",
        mode: "append",
        questions: [
          {
            questionText: previewJson.questions[0].questionText,
            optionA: previewJson.questions[0].optionA,
            optionB: previewJson.questions[0].optionB,
            optionC: "17",
            optionD: previewJson.questions[0].optionD,
            correctOption: "D",
          },
        ],
      })
    );
    expect(appendRes.status).toBe(200);
    expect(await appendRes.json()).toMatchObject({
      ok: true,
      insertedCount: 1,
      archivedCount: 0,
    });

    const db = getDb(dbPath);
    const activeAfterAppend = db
      .select()
      .from(questions)
      .where(eq(questions.isArchived, false))
      .all();
    expect(activeAfterAppend).toHaveLength(3);

    // Commit in replace mode -> archives previous 3, inserts 2 new
    const replaceRes = await importDocxPost(
      jsonReq("http://localhost/api/admin/questions/import-docx", "POST", {
        action: "commit",
        level: "SMP",
        subject: "MATEMATIKA",
        mode: "replace",
        questions: previewJson.questions.map((q: Record<string, string>) => ({
          questionText: q.questionText,
          optionA: q.optionA,
          optionB: q.optionB,
          optionC: q.optionC === "!7" ? "17" : q.optionC,
          optionD: q.optionD,
          correctOption: q.correctOption,
        })),
      })
    );
    expect(replaceRes.status).toBe(200);
    expect(await replaceRes.json()).toMatchObject({
      ok: true,
      insertedCount: 2,
      archivedCount: 3,
    });

    const activeAfterReplace = db
      .select()
      .from(questions)
      .where(eq(questions.isArchived, false))
      .all();
    expect(activeAfterReplace).toHaveLength(2);
  });

  it("enforces token readiness & activation guard and reports 5-subject readiness", async () => {
    const dbPath = setupTestDb();
    await loginAsAdmin();

    // Seed 10 questions for 4 subjects, but only 5 for AGAMA_ISLAM
    for (const subject of SUBJECTS) {
      seedSubjectQuestions(dbPath, "SMP", subject, subject === "AGAMA_ISLAM" ? 5 : 10);
    }

    // Reject creating an active token when AGAMA_ISLAM < 10
    const rejectActiveRes = await tokensPost(
      jsonReq("http://localhost/api/admin/tokens", "POST", {
        code: "SMP-GEL-1",
        label: "Gelombang 1",
        level: "SMP",
        durationMinutes: 90,
        questionsPerSubject: 10,
        isActive: true,
      })
    );
    expect(rejectActiveRes.status).toBe(400);
    const rejectJson = await rejectActiveRes.json();
    expect(rejectJson.ok).toBe(false);
    expect(rejectJson.code).toBe("BANK_INCOMPLETE");
    expect(rejectJson.readiness.ready).toBe(false);
    expect(rejectJson.readiness.counts.AGAMA_ISLAM).toBe(5);

    // Allow creating inactive draft token
    const draftRes = await tokensPost(
      jsonReq("http://localhost/api/admin/tokens", "POST", {
        code: "SMP-GEL-1",
        label: "Gelombang 1",
        level: "SMP",
        durationMinutes: 90,
        questionsPerSubject: 10,
        isActive: false,
      })
    );
    expect(draftRes.status).toBe(201);
    const draftJson = await draftRes.json();
    const tokenId = draftJson.token.id as number;
    expect(draftJson.token.readiness.ready).toBe(false);

    // Activating via PATCH still fails while bank incomplete
    const patchFailRes = await tokenPatch(
      jsonReq(`http://localhost/api/admin/tokens/${tokenId}`, "PATCH", {
        isActive: true,
      }),
      { params: Promise.resolve({ id: String(tokenId) }) }
    );
    expect(patchFailRes.status).toBe(400);

    // Add 5 more AGAMA_ISLAM questions -> now all 5 subjects >= 10
    seedSubjectQuestions(dbPath, "SMP", "AGAMA_ISLAM", 5);

    const listRes = await tokensGet();
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.tokens[0].readiness.ready).toBe(true);

    const patchSuccessRes = await tokenPatch(
      jsonReq(`http://localhost/api/admin/tokens/${tokenId}`, "PATCH", {
        isActive: true,
      }),
      { params: Promise.resolve({ id: String(tokenId) }) }
    );
    expect(patchSuccessRes.status).toBe(200);
    expect((await patchSuccessRes.json()).token.isActive).toBe(true);
  });

  it("safely archives referenced questions on edit/delete, handles results/CSV export, monitor actions, and settings", async () => {
    const dbPath = setupTestDb();
    await loginAsAdmin();
    seedFullBank(dbPath, "SMA", 10);

    const tokenRes = await tokensPost(
      jsonReq("http://localhost/api/admin/tokens", "POST", {
        code: "SMA-TEST-01",
        label: "Gelombang SMA",
        level: "SMA",
        durationMinutes: 90,
        questionsPerSubject: 10,
        isActive: true,
      })
    );
    expect(tokenRes.status).toBe(201);
    const tokenId = (await tokenRes.json()).token.id as number;

    // Student joins exam
    const joinResult = joinOrResumeExam(
      {
        level: "SMA",
        studentName: "Zaid Al-Farisi",
        originSchool: "SMP Islam Terpadu",
        tokenCode: "SMA-TEST-01",
        ipAddress: "10.0.0.10",
        userAgent: "vitest",
      },
      dbPath
    );
    expect(joinResult.ok).toBe(true);
    if (!joinResult.ok) return;

    const db = getDb(dbPath);
    const sqRow = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, joinResult.sessionId))
      .limit(1)
      .get()!;
    const referencedQuestionId = sqRow.questionId!;

    // Edit referenced question -> archives old row and creates fresh active row
    const editRes = await questionPatch(
      jsonReq(`http://localhost/api/admin/questions/${referencedQuestionId}`, "PATCH", {
        questionText: "Teks soal revisi terbaru",
      }),
      { params: Promise.resolve({ id: String(referencedQuestionId) }) }
    );
    expect(editRes.status).toBe(200);
    const editJson = await editRes.json();
    expect(editJson.archivedPreviousId).toBe(referencedQuestionId);
    expect(editJson.question.id).not.toBe(referencedQuestionId);

    const oldRow = db
      .select()
      .from(questions)
      .where(eq(questions.id, referencedQuestionId))
      .get()!;
    expect(oldRow.isArchived).toBe(true);

    // Snapshot in sessionQuestions stays untouched
    const sqAfterEdit = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.id, sqRow.id))
      .get()!;
    expect(sqAfterEdit.questionTextSnapshot).toBe(sqRow.questionTextSnapshot);

    // Deleting an unreferenced question deletes it; deleting referenced soft-archives it
    const createManualRes = await questionsPost(
      jsonReq("http://localhost/api/admin/questions", "POST", {
        level: "SMA",
        subject: "MATEMATIKA",
        questionText: "Manual draft",
        optionA: "1",
        optionB: "2",
        optionC: "3",
        optionD: "4",
        correctOption: "A",
      })
    );
    expect(createManualRes.status).toBe(201);
    const manualId = (await createManualRes.json()).question.id as number;
    const deleteUnrefRes = await questionDelete(
      jsonReq(`http://localhost/api/admin/questions/${manualId}`, "DELETE"),
      { params: Promise.resolve({ id: String(manualId) }) }
    );
    expect(deleteUnrefRes.status).toBe(200);
    expect(await deleteUnrefRes.json()).toMatchObject({ ok: true, deleted: true });

    // Deleting another referenced question soft-archives it instead of hard-deleting
    const secondSqRow = db
      .select()
      .from(sessionQuestions)
      .where(eq(sessionQuestions.sessionId, joinResult.sessionId))
      .all()
      .find((r) => r.questionId !== null && r.questionId !== referencedQuestionId)!;
    const deleteRefRes = await questionDelete(
      jsonReq(`http://localhost/api/admin/questions/${secondSqRow.questionId}`, "DELETE"),
      { params: Promise.resolve({ id: String(secondSqRow.questionId) }) }
    );
    expect(deleteRefRes.status).toBe(200);
    expect(await deleteRefRes.json()).toMatchObject({
      ok: true,
      archived: true,
      deleted: false,
    });
    const archivedDeletedRow = db
      .select()
      .from(questions)
      .where(eq(questions.id, secondSqRow.questionId!))
      .get()!;
    expect(archivedDeletedRow.isArchived).toBe(true);

    // Monitor + RESET_LOCK + FORCE_SUBMIT
    const monitorRes = await monitorGet(jsonReq("http://localhost/api/admin/monitor", "GET"));
    expect(monitorRes.status).toBe(200);
    const monitorJson = await monitorRes.json();
    expect(monitorJson.sessions).toHaveLength(1);
    expect(monitorJson.sessions[0].resumeCode).toMatch(/^\d{4}$/);

    const resetRes = await sessionActionPost(
      jsonReq(
        `http://localhost/api/admin/sessions/${joinResult.sessionId}/action`,
        "POST",
        { action: "RESET_LOCK" }
      ),
      { params: Promise.resolve({ id: String(joinResult.sessionId) }) }
    );
    expect(resetRes.status).toBe(200);
    const sessionAfterReset = db
      .select()
      .from(examSessions)
      .where(eq(examSessions.id, joinResult.sessionId))
      .get()!;
    expect(sessionAfterReset.takeoverUnlocked).toBe(true);
    expect(sessionAfterReset.sessionSecret).toBeNull();

    const forceRes = await sessionActionPost(
      jsonReq(
        `http://localhost/api/admin/sessions/${joinResult.sessionId}/action`,
        "POST",
        { action: "FORCE_SUBMIT" }
      ),
      { params: Promise.resolve({ id: String(joinResult.sessionId) }) }
    );
    expect(forceRes.status).toBe(200);

    // Results list, detail, and CSV export endpoint
    const resultsRes = await resultsGet(
      jsonReq(`http://localhost/api/admin/results?level=SMA&tokenId=${tokenId}`, "GET")
    );
    expect(resultsRes.status).toBe(200);
    const resultsJson = await resultsRes.json();
    expect(resultsJson.results).toHaveLength(1);
    expect(resultsJson.results[0].status).toBe("SUBMITTED");

    const detailRes = await resultDetailGet(
      jsonReq(`http://localhost/api/admin/results/${joinResult.sessionId}`, "GET"),
      { params: Promise.resolve({ id: String(joinResult.sessionId) }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.questions).toHaveLength(50);

    const exportRes = await resultsExportGet(
      jsonReq("http://localhost/api/admin/results/export?level=SMA", "GET")
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get("content-type")).toContain("text/csv");
    const exportBytes = Buffer.from(await exportRes.arrayBuffer());
    expect(exportBytes.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    const exportText = exportBytes.toString("utf8");
    expect(exportText.startsWith("\uFEFF")).toBe(true);
    expect(exportText).toContain("Zaid Al-Farisi");

    // Deleting a token with existing sessions returns 409
    const tokenDeleteBlocked = await tokenDelete(
      jsonReq(`http://localhost/api/admin/tokens/${tokenId}`, "DELETE"),
      { params: Promise.resolve({ id: String(tokenId) }) }
    );
    expect(tokenDeleteBlocked.status).toBe(409);

    // Settings GET & PATCH
    const patchSettingsRes = await settingsPatch(
      jsonReq("http://localhost/api/admin/settings", "PATCH", {
        violationsPerLock: 5,
        lockDurationSeconds: 90,
        allowedIpPrefixes: "192.168.10.",
      })
    );
    expect(patchSettingsRes.status).toBe(200);
    expect(await patchSettingsRes.json()).toMatchObject({
      ok: true,
      settings: {
        violationsPerLock: 5,
        lockDurationSeconds: 90,
        allowedIpPrefixes: "192.168.10.",
      },
    });
  });
});
