# Tes Masuk SMP & SMA Islam Mumtaz Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun aplikasi web CBT tes seleksi masuk SMP & SMA Islam Mumtaz dengan anti-cheat Chromebook (kunci layar 1 menit otomatis setiap 3x pelanggaran), impor soal `.docx`, penilaian otomatis khusus admin, dan paket deployment HTTPS untuk server Linux.

**Architecture:** Aplikasi fullstack Next.js (App Router, TypeScript) dengan SQLite (`better-sqlite3` + Drizzle ORM mode WAL) dan Tailwind CSS tanpa aset/CDN eksternal. Seluruh state kritis ujian—acak 5×10 soal, urutan opsi, sisa waktu, penghitung pelanggaran, timer kunci 60 detik, dan snapshot soal—dikelola penuh di server; antarmuka ujian ChromeOS menjalankan penguncian layar penuh, blokir input, dan pelaporan pelanggaran ke server.

**Tech Stack:** Next.js 15+ (App Router, TypeScript, output `standalone`), React 19, Tailwind CSS v4, `better-sqlite3`, Drizzle ORM, `mammoth`, `zod`, `vitest`, Docker + Caddy/Nginx HTTPS.

**Spec:** `docs/superpowers/specs/2026-11-26-tes-masuk-mumtaz-design.md`

## Global Constraints

- Jenjang tetap: `SMP` dan `SMA`; 5 mata pelajaran wajib per jenjang: `MATEMATIKA`, `BAHASA_INDONESIA`, `BAHASA_INGGRIS`, `IPAS`, `AGAMA_ISLAM`.
- Soal 100% pilihan ganda (`A`–`D`) teks biasa, berdiri sendiri per butir, opsi berurutan ke bawah; impor `.docx` mendukung pratinjau/edit sebelum simpan.
- Jumlah soal per tes: default `10` soal acak per mata pelajaran (`50` soal total), opsi `A`–`D` diacak per siswa.
- Aturan pelanggaran mandiri: setiap `3x` pelanggaran mengunci layar selama `60` detik (`1` menit) dengan countdown server-backed dan keterangan penyebab, lalu terbuka otomatis tanpa pengawas; timer ujian utama tetap berjalan.
- Nilai langsung dihitung otomatis saat submit/waktu habis, tetapi **tidak pernah dikirim atau ditampilkan** ke sisi siswa; hanya admin yang dapat melihat dan mengekspornya.
- Produksi online HTTPS by default (`COOKIE_SECURE=true`, `TRUST_PROXY=true` saat production; dapat di-override ke `false` di `.env` lokal saat dev `http://localhost`), bebas Google Fonts/CDN eksternal.

## Review Focus

- **Word Automatic Numbering di `.docx`:** File `.docx` yang memakai *bullet/numbering* otomatis Word (`<ol><li>` pada output HTML `mammoth`) tidak boleh kehilangan nomor soal atau huruf opsi `A–D` saat diimpor. (Di-pin oleh test di Task 2.)
- **Burst Event Chromebook (`Esc`/`Alt+Tab`):** Beberapa event browser (`fullscreenchange`, `blur`, `visibilitychange`) yang terjadi berdekatan (<2 detik) tidak boleh langsung dihitung sebagai 3 pelanggaran sekaligus. (Di-pin oleh test di Task 4 & Task 6.)
- **Ketahanan Kunci 60 Detik & Guest-Mode Restart:** Refresh halaman saat `lockedUntil > now` wajib mempertahankan sisa waktu kunci dan menolak penyimpanan jawaban; jika cookie terhapus saat restart, **Kode Lanjut 4-digit** memulihkan sesi sekaligus memutus browser lama via rotasi `sessionSecret`. (Di-pin oleh test di Task 4.)
- **Integritas Riwayat Nilai Saat Edit/Timpa Soal:** Mengedit, mengarsipkan, atau menimpa soal via `.docx` tidak boleh memicu error *foreign key* SQLite atau mengubah teks soal maupun skor peserta ujian yang sudah berjalan/selesai. (Di-pin oleh test di Task 4 & Task 7.)
- **Zero Answer/Score Leak ke Sisi Siswa:** Payload API siswa (`/api/exam/state`, `/api/exam/answer`, `/api/exam/submit`) tidak boleh memuat `correctOption`, `correctOptionSnapshot`, `isCorrect`, `totalScore`, atau `subjectScoresJson`. (Di-pin oleh test di Task 5.)

---

## File Structure

- `package.json`, `next.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `.gitignore` — Konfigurasi proyek, `output: "standalone"`, test runner, dan variabel lingkungan HTTPS.
- `src/lib/constants.ts` — Enum/konstanta `LEVELS` (`SMP`, `SMA`), `SUBJECTS` (5 mapel + label), `VIOLATION_TYPES`, dan default aturan ujian (`10` soal/mapel, `3` pelanggaran/lock, `60` detik lock).
- `src/lib/env.ts` — Pembaca konfigurasi `.env` dengan validasi tipe (`DATABASE_PATH`, `SESSION_SECRET`, `COOKIE_SECURE`, `TRUST_PROXY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`).
- `src/db/schema.ts`, `src/db/index.ts`, `src/db/migrate.ts` — Skema Drizzle SQLite (`admins`, `questions`, `examTokens`, `examSessions`, `sessionQuestions`, `violationLogs`, `appSettings`), koneksi singleton `WAL` mode, dan inisialisasi skema/seed admin otomatis.
- `src/lib/docx-parser.ts` — Parser `.docx` (`parseDocxBuffer`, `parseQuestionBlocks`) via `mammoth` + validator baris (`D.18`, `C.!7`, `<ol><li>`, opsi kurang, jawaban tidak valid).
- `src/lib/auth.ts` — Hashing password `scrypt`, penandatanganan & verifikasi cookie `httpOnly` (`COOKIE_SECURE`), pembacaan IP di balik proxy (`TRUST_PROXY`), dan validasi IP whitelist.
- `src/lib/exam-engine.ts` — Logika inti CBT: normalisasi identitas, generator `resumeCode` 4-digit, acak `N` soal per 5 mapel + acak opsi `A–D` + snapshot soal, `recordViolation`, `saveAnswer`, `submitSession`, serta fungsi arsip/edit aman soal.
- `src/lib/csv.ts` — Generator CSV UTF-8 BOM untuk ekspor nilai admin.
- `src/app/layout.tsx`, `src/app/globals.css` — Layout global tanpa font CDN + `@media print { display: none !important; }` saat mode ujian.
- `src/app/page.tsx`, `src/components/student/JoinExamForm.tsx` — Landing page pilihan SMP / SMA + form Nama, Asal Sekolah, Token, dan langkah Kode Lanjut 4-digit.
- `src/app/ujian/page.tsx`, `src/components/exam/ExamRunner.tsx`, `src/components/exam/AntiCheatGuard.tsx`, `src/components/exam/LockOverlay.tsx` — Ruang ujian Chromebook, penguncian fullscreen & shortcut, debounce pelanggaran, overlay countdown 1 menit, navigasi 50 soal, dan auto-save.
- `src/app/selesai/page.tsx` — Halaman konfirmasi selesai tanpa nilai.
- `src/app/api/exam/**/route.ts` — Endpoint `join`, `state`, `answer`, `violation`, `submit` khusus peserta.
- `src/app/admin/**/page.tsx`, `src/components/admin/**` — Panel admin: login, bank soal + impor `.docx`, token, hasil & detail jawaban/pelanggaran, monitor sesi, dan pengaturan IP/lock.
- `src/app/api/admin/**/route.ts` — Endpoint admin terproteksi cookie admin.
- `Dockerfile`, `docker-compose.yml`, `deploy/Caddyfile`, `deploy/nginx.conf`, `deploy/setup-linux.sh`, `README.md` — Paket deployment HTTPS server Linux.

---

### Task 1: Project Scaffolding, SQLite Schema & Env Config

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `.gitignore`
- Create: `src/lib/constants.ts`, `src/lib/env.ts`, `src/db/schema.ts`, `src/db/index.ts`, `src/db/migrate.ts`
- Create: `src/app/layout.tsx`, `src/app/globals.css`
- Test: `tests/db-schema.test.ts`

**Interfaces:**
- Produces:
  - `src/lib/constants.ts`: `LEVELS`, `SUBJECTS`, `SUBJECT_LABELS`, `VIOLATION_TYPES`, `ExamLevel`, `SubjectCode`, `OptionKey`, `ViolationType`
  - `src/lib/env.ts`: `getEnv(): AppEnv`
  - `src/db/schema.ts`: Drizzle tables `admins`, `questions`, `examTokens`, `examSessions`, `sessionQuestions`, `violationLogs`, `appSettings`
  - `src/db/index.ts`: `getDb(dbPath?: string): BetterSQLite3Database`, `ensureDatabaseInitialized(dbPath?: string): void`

- [ ] **Step 1: Initialize git repo & Next.js project dependencies**

Run in workspace root:
`git init && npm init -y && npm install next@latest react@latest react-dom@latest better-sqlite3 drizzle-orm mammoth zod && npm install -D typescript @types/node @types/react @types/react-dom @types/better-sqlite3 tailwindcss @tailwindcss/postcss vitest @vitejs/plugin-react`
Expected: `package.json` and `node_modules` installed cleanly without native build errors on `better-sqlite3`.

- [ ] **Step 2: Create config files (`tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`, `.gitignore`)**

Set `next.config.ts` with `output: "standalone"` and `serverExternalPackages: ["better-sqlite3", "mammoth"]`. Configure `.env.example` with production HTTPS defaults (`COOKIE_SECURE=true`, `TRUST_PROXY=true`, `DATABASE_PATH=./data/mumtaz-cbt.db`, `SESSION_SECRET`, `ADMIN_USERNAME=admin`, `ADMIN_PASSWORD`). Add `data/`, `.next/`, `node_modules/`, `.env` to `.gitignore`.

- [ ] **Step 3: Write the failing DB & env test**

Create `tests/db-schema.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb, ensureDatabaseInitialized } from "@/db";
import { questions, appSettings } from "@/db/schema";
import { SUBJECTS, LEVELS } from "@/lib/constants";
import { getEnv } from "@/lib/env";

describe("database initialization and constants", () => {
  it("defines SMP/SMA levels and 5 fixed subjects", () => {
    expect(LEVELS).toEqual(["SMP", "SMA"]);
    expect(SUBJECTS).toEqual([
      "MATEMATIKA",
      "BAHASA_INDONESIA",
      "BAHASA_INGGRIS",
      "IPAS",
      "AGAMA_ISLAM",
    ]);
  });

  it("defaults COOKIE_SECURE and TRUST_PROXY to true in production", () => {
    const env = getEnv({ NODE_ENV: "production", SESSION_SECRET: "a".repeat(32) });
    expect(env.cookieSecure).toBe(true);
    expect(env.trustProxy).toBe(true);
  });

  it("creates SQLite tables in WAL mode with foreign keys enabled", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mumtaz-db-"));
    const dbPath = path.join(tmpDir, "test.db");
    ensureDatabaseInitialized(dbPath);
    const db = getDb(dbPath);
    const inserted = db
      .insert(questions)
      .values({
        level: "SMP",
        subject: "MATEMATIKA",
        questionText: "3 x 6 = ?",
        optionA: "15",
        optionB: "16",
        optionC: "17",
        optionD: "18",
        correctOption: "D",
      })
      .returning()
      .get();
    expect(inserted.isArchived).toBe(false);
    const settings = db.select().from(appSettings).all();
    expect(settings.length).toBeGreaterThanOrEqual(2);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run tests/db-schema.test.ts`
Expected: FAIL with module not found (`@/db` / `@/lib/constants`).

- [ ] **Step 5: Implement `src/lib/constants.ts`, `src/lib/env.ts`, `src/db/schema.ts`, `src/db/migrate.ts`, `src/db/index.ts`, `src/app/layout.tsx`, `src/app/globals.css`**

Implement schema matching spec Section 5 (`questions.isArchived`, `examSessions.resumeCode`, `sessionQuestions` snapshot columns, `appSettings` default `violationsPerLock="3"` and `lockDurationSeconds="60"`), `WAL` pragma + `foreign_keys = ON`, and `getEnv(overrideEnv?)` parsing booleans cleanly (`COOKIE_SECURE` defaults to `true` when `NODE_ENV === "production"`, `false` otherwise unless explicitly set).

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run tests/db-schema.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js project, env config, and SQLite Drizzle schema"
```

---

### Task 2: DOCX Parser & Question Validation Engine

**Files:**
- Create: `src/lib/docx-parser.ts`
- Test: `tests/docx-parser.test.ts`

**Interfaces:**
- Consumes: `src/lib/constants.ts` (`OptionKey`)
- Produces:
  - `ParsedQuestionDraft`: `{ tempId: string; sourceNumber: string | null; questionText: string; optionA: string; optionB: string; optionC: string; optionD: string; correctOption: OptionKey | ""; warnings: string[]; isValid: boolean }`
  - `parseQuestionLines(lines: string[]): ParsedQuestionDraft[]`
  - `parseDocxBuffer(buffer: Buffer): Promise<{ questions: ParsedQuestionDraft[]; totalBlocks: number }>`

- [ ] **Step 1: Write the failing tests for `.docx` parser (including Word `<ol><li>` lists & Review Focus quirks)**

Create `tests/docx-parser.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { parseQuestionLines, htmlToLogicalLines } from "@/lib/docx-parser";

describe("docx question parser", () => {
  it("parses standard format and tolerant spacing like D.18 and Jawaban : D", () => {
    const lines = [
      "1. berapa hasil dari 3 x 6 ?",
      "A. 15",
      "B. 16",
      "C.!7",
      "D.18",
      "Jawaban : D",
    ];
    const result = parseQuestionLines(lines);
    expect(result).toHaveLength(1);
    expect(result[0].questionText).toBe("berapa hasil dari 3 x 6 ?");
    expect(result[0].optionC).toBe("!7");
    expect(result[0].optionD).toBe("18");
    expect(result[0].correctOption).toBe("D");
    expect(result[0].isValid).toBe(true);
    expect(result[0].warnings.some((w) => w.includes("!7"))).toBe(true);
  });

  it("handles multiline question stems and flags invalid/missing answers", () => {
    const lines = [
      "2) Perhatikan pernyataan berikut:",
      "Ibu membeli 2 kg gula.",
      "A) Rp20.000",
      "B) Rp24.000",
      "C) Rp28.000",
      "D) Rp30.000",
      "Jawaban: Z",
    ];
    const result = parseQuestionLines(lines);
    expect(result).toHaveLength(1);
    expect(result[0].questionText).toContain("Ibu membeli 2 kg gula.");
    expect(result[0].isValid).toBe(false);
    expect(result[0].correctOption).toBe("");
  });

  it("reconstructs Word automatic <ol><li> numbered questions and A-D sublists", () => {
    const html = `
      <ol>
        <li>Ibukota Indonesia yang bersejarah?
          <ol type="A">
            <li>Surabaya</li>
            <li>Jakarta</li>
            <li>Bandung</li>
            <li>Medan</li>
          </ol>
          <p>Jawaban : B</p>
        </li>
      </ol>`;
    const lines = htmlToLogicalLines(html);
    const result = parseQuestionLines(lines);
    expect(result).toHaveLength(1);
    expect(result[0].questionText).toBe("Ibukota Indonesia yang bersejarah?");
    expect(result[0].optionA).toBe("Surabaya");
    expect(result[0].optionB).toBe("Jakarta");
    expect(result[0].correctOption).toBe("B");
    expect(result[0].isValid).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/docx-parser.test.ts`
Expected: FAIL with module `@/lib/docx-parser` not found.

- [ ] **Step 3: Implement `src/lib/docx-parser.ts`**

Use `mammoth.convertToHtml({ buffer })` in `parseDocxBuffer`, convert `<ol><li>` (outer `1.`, inner `A.`–`D.`) and `<p>`/`<br>` into trimmed logical text lines via `htmlToLogicalLines`, then segment into question blocks with `parseQuestionLines` handling optional spaces (`^[A-Da-d][\.\)]\s*(.+)$`, `^Jawaban\s*:\s*([A-Da-d])$`), flagging missing options, invalid answers, and suspicious leading punctuation like `!` on numeric answers.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/docx-parser.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/docx-parser.ts tests/docx-parser.test.ts
git commit -m "feat: add tolerant DOCX question parser with Word list support"
```

---

### Task 3: Auth, Session Cookies, Admin Auth & IP Whitelist

**Files:**
- Create: `src/lib/auth.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: `src/lib/env.ts` (`getEnv`), `src/db/index.ts` (`getDb`), `src/db/schema.ts` (`admins`)
- Produces:
  - `hashPassword(password: string): string`
  - `verifyPassword(password: string, storedHash: string): boolean`
  - `signToken(payload: Record<string, unknown>, secret: string): string`
  - `verifySignedToken<T>(token: string, secret: string): T | null`
  - `getCookieOptions(maxAgeSeconds?: number): { httpOnly: true; secure: boolean; sameSite: "lax"; path: "/"; maxAge?: number }`
  - `getClientIp(headers: Headers): string`
  - `isIpAllowed(clientIp: string, allowedPrefixesRaw: string): boolean`
  - `ensureInitialAdmin(dbPath?: string): void`
  - `requireAdminFromCookies(): Promise<{ adminId: number; username: string } | null>`

- [ ] **Step 1: Write the failing tests for password hashing, signed cookies, proxy IP & IP whitelist**

Create `tests/auth.test.ts` testing:
1. `hashPassword` + `verifyPassword` roundtrip & wrong password rejection.
2. `signToken` + `verifySignedToken` expiration & tamper rejection.
3. `getCookieOptions()` returns `secure: true` under default production env and `secure: false` when `COOKIE_SECURE=false`.
4. `getClientIp` reads leftmost `x-forwarded-for` only when `TRUST_PROXY=true`, and `isIpAllowed("192.168.10.45", "192.168.10., 10.0.0.")` returns `true` while `"203.0.113.5"` returns `false` (and empty `allowedPrefixesRaw` allows all).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/auth.test.ts`
Expected: FAIL with module `@/lib/auth` not found.

- [ ] **Step 3: Implement `src/lib/auth.ts`**

Use Node `crypto.scryptSync` + `timingSafeEqual` for passwords, HMAC-SHA256 base64url signed cookies, and `TRUST_PROXY`/`COOKIE_SECURE` from `getEnv()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth.ts tests/auth.test.ts
git commit -m "feat: add scrypt auth, HTTPS-aware signed cookies, and IP whitelist helpers"
```

---

### Task 4: Exam Engine (5x10 Randomizer, Resume Code, 3x Lock 60s, Snapshot & Scoring)

**Files:**
- Create: `src/lib/exam-engine.ts`
- Test: `tests/exam-engine.test.ts`

**Interfaces:**
- Consumes: `src/db/index.ts`, `src/db/schema.ts`, `src/lib/constants.ts`
- Produces:
  - `normalizeIdentity(value: string): string`
  - `joinOrResumeExam(input: { level: ExamLevel; studentName: string; originSchool: string; tokenCode: string; currentSessionSecret?: string | null; resumeCode?: string | null; ipAddress: string; userAgent: string }, dbPath?: string): JoinExamResult`
  - `getStudentExamState(sessionId: number, sessionSecret: string, dbPath?: string): StudentExamState | null`
  - `saveStudentAnswer(input: { sessionId: number; sessionSecret: string; orderIndex: number; selectedOption: OptionKey }, dbPath?: string): { ok: true } | { ok: false; code: "LOCKED" | "EXPIRED" | "SUBMITTED" | "UNAUTHORIZED"; lockedUntil?: number }`
  - `recordStudentViolation(input: { sessionId: number; sessionSecret: string; type: ViolationType; detail?: string }, dbPath?: string): ViolationResult`
  - `submitStudentExam(input: { sessionId: number; sessionSecret?: string; forceByAdmin?: boolean }, dbPath?: string): SubmitResult`
  - `archiveAndReplaceSubjectQuestions(input: { level: ExamLevel; subject: SubjectCode; newQuestions: Array<...>; mode: "append" | "replace" }, dbPath?: string): { insertedCount: number; archivedCount: number }`

- [ ] **Step 1: Write the failing tests covering randomization, resume code, 3x lock 60s, debounce, snapshot safety, and scoring**

Create `tests/exam-engine.test.ts` covering:
1. Seeds 25 questions for each of the 5 subjects for `SMP`; `joinOrResumeExam` selects exactly 10 per subject (50 total), shuffles options `A–D` with valid `optionOrderJson`, returns a 4-digit `resumeCode`, and rejects tokens when a subject has `< 10` active questions or wrong level (`SMA`).
2. `getStudentExamState` returns 50 questions **without** `correctOptionSnapshot` or `isCorrect`.
3. `recordStudentViolation`: 2 violations within 1.5s from rapid burst only increment once (server-side 1.5s debounce guard); hitting 3rd, 6th violation sets `lockedUntil = now + 60_000` ms (`isLocked: true`), and `saveStudentAnswer` returns `{ ok: false, code: "LOCKED" }` while `lockedUntil > now` even if requested directly via API. Once `now >= lockedUntil`, `saveStudentAnswer` succeeds again without admin action.
4. `joinOrResumeExam` with same `(token, name, school)`:
   - With matching `sessionSecret`: resumes directly.
   - Without cookie (simulating Guest Mode reboot): returns `{ status: "RESUME_CODE_REQUIRED" }`; retrying with wrong `resumeCode` fails; retrying with correct 4-digit `resumeCode` succeeds and rotates `sessionSecret` (invalidating the old browser secret).
5. `submitStudentExam` computes `correctCount`, `totalScore` (0–100), and `subjectScoresJson` for all 5 subjects; subsequent `joinOrResumeExam` rejects `SUBMITTED` session.
6. Calling `archiveAndReplaceSubjectQuestions(..., mode: "replace")` after a session exists archives old `questions` rows (`isArchived: true`) without foreign key error and without altering the old session's `questionTextSnapshot` or `totalScore`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/exam-engine.test.ts`
Expected: FAIL with module `@/lib/exam-engine` not found.

- [ ] **Step 3: Implement `src/lib/exam-engine.ts`**

Implement transactional `better-sqlite3` queries in Drizzle:
- `joinOrResumeExam`: validate token active + not expired + level match + >= `questionsPerSubject` active questions per all 5 subjects; check `(tokenId, normalizedName, normalizedSchool)` inside transaction; generate 4-digit `resumeCode` (`1000`–`9999`), 32-byte hex `sessionSecret`, Fisher-Yates pick `questionsPerSubject` per subject + shuffled option map `["A","B","C","D"]`, store `questionTextSnapshot`, `optionsSnapshotJson`, `correctOptionSnapshot`.
- `recordStudentViolation`: check last `violationLogs` timestamp for session (if `< 1500ms`, return current state without incrementing so burst browser events don't triple-count); otherwise insert log, increment `violationCount`, and if `violationCount % violationsPerLock === 0` set `lockedUntil = now + lockDurationSeconds * 1000`.
- `saveStudentAnswer`: verify `sessionSecret`, `status === "IN_PROGRESS"`, `now < expiresAt` (auto-submit if expired!), and `!(lockedUntil && now < lockedUntil)`.
- `submitStudentExam`: grade `sessionQuestions.selectedOption` mapped via `optionOrderJson` against `correctOptionSnapshot`, compute `totalScore` (`Math.round((correct / total) * 10000) / 100`) and per-subject stats `{ correct, total, score }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/exam-engine.test.ts`
Expected: PASS (all 6 test cases).

- [ ] **Step 5: Commit**

```bash
git add src/lib/exam-engine.ts tests/exam-engine.test.ts
git commit -m "feat: implement CBT exam engine, 5x10 randomizer, resume code, 3x lock, and scoring"
```

---

### Task 5: Student API Routes, Landing Page (`SMP`/`SMA`) & Completion Page

**Files:**
- Create: `src/app/api/exam/join/route.ts`
- Create: `src/app/api/exam/state/route.ts`
- Create: `src/app/api/exam/answer/route.ts`
- Create: `src/app/api/exam/violation/route.ts`
- Create: `src/app/api/exam/submit/route.ts`
- Create: `src/components/student/JoinExamForm.tsx`
- Create: `src/app/page.tsx`
- Create: `src/app/selesai/page.tsx`
- Test: `tests/student-api-privacy.test.ts`

**Interfaces:**
- Consumes: `src/lib/exam-engine.ts`, `src/lib/auth.ts`, `src/lib/constants.ts`
- Produces:
  - HTTP endpoints:
    - `POST /api/exam/join` (`{ level, studentName, originSchool, tokenCode, resumeCode? }`) → sets `mumtaz_exam_session` signed `httpOnly` cookie
    - `GET /api/exam/state` → returns sanitized `StudentExamState` (questions without answers, server `now`, `expiresAt`, `lockedUntil`, `violationCount`, `resumeCode`)
    - `POST /api/exam/answer` (`{ orderIndex, selectedOption }`)
    - `POST /api/exam/violation` (`{ type, detail? }`)
    - `POST /api/exam/submit` → grades in DB, clears exam cookie, returns `{ ok: true, status: "SUBMITTED" }` (no score!)

- [ ] **Step 1: Write the failing API privacy & join/submit tests**

Create `tests/student-api-privacy.test.ts` calling the Next.js route handlers directly (mocking `next/headers` cookies/headers or extracting pure handler helpers) to verify:
1. `POST /api/exam/join` sets cookie and returns `200` on valid token, `409` `{ code: "RESUME_CODE_REQUIRED" }` when existing session cookie is absent, `403` when IP whitelist rejects client IP.
2. `GET /api/exam/state` serialized JSON string contains **none** of `"correctOption"`, `"correctOptionSnapshot"`, `"isCorrect"`, `"totalScore"`, `"subjectScores"`.
3. `POST /api/exam/submit` returns `{ ok: true, status: "SUBMITTED" }` with **no** score fields, while DB `exam_sessions` row has `totalScore` populated.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/student-api-privacy.test.ts`
Expected: FAIL with route modules not found.

- [ ] **Step 3: Implement student API routes, landing page (`src/app/page.tsx`), `JoinExamForm.tsx`, and `src/app/selesai/page.tsx`**

- Landing page (`/`): Clean Islamic-modern header for **SMP & SMA Islam Mumtaz**, two clear selection cards (**Tes Masuk SMP** / **Tes Masuk SMA**), selecting one reveals the 3-field form (**Nama Lengkap**, **Asal Sekolah**, **Token Ujian**) and inline step for **Kode Lanjut 4-digit** if the server returns `RESUME_CODE_REQUIRED`.
- `/selesai`: Displays clear completion confirmation with student name/level/timestamp only (zero score/grade details) and subtle link back to `/`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/student-api-privacy.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/page.tsx src/app/selesai/page.tsx src/components/student/JoinExamForm.tsx src/app/api/exam tests/student-api-privacy.test.ts
git commit -m "feat: add student landing page, join/resume flow, and privacy-safe exam APIs"
```

---

### Task 6: Chromebook Anti-Cheat Exam UI (`/ujian`)

**Files:**
- Create: `src/components/exam/AntiCheatGuard.tsx`
- Create: `src/components/exam/LockOverlay.tsx`
- Create: `src/components/exam/ExamRunner.tsx`
- Create: `src/app/ujian/page.tsx`
- Test: `tests/anticheat-client.test.ts`

**Interfaces:**
- Consumes: `/api/exam/state`, `/api/exam/answer`, `/api/exam/violation`, `/api/exam/submit`
- Produces:
  - `shouldBlockExamKeyEvent(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): { blocked: boolean; reason?: string }` (pure helper extracted for unit testing)
  - `isSignificantViewportShrink(initial: { w: number; h: number }, current: { w: number; h: number }): boolean`
  - `AntiCheatGuard` React component enforcing Fullscreen, blocking context menu/copy/cut/paste/drag/print/DevTools shortcuts, detecting `visibilitychange`, `blur`, `fullscreenchange`, `resize` split-screen, and docked DevTools with 2s client debounce.
  - `LockOverlay` React component showing 60s server-synced countdown (`01:00` → `00:00`), cause message (`"Layar dikunci selama 1 menit karena sudah melakukan 3x pelanggaran."`), and automatic self-unlock at `00:00`.

- [ ] **Step 1: Write the failing unit tests for key blocking, split-screen detection, and violation debounce**

Create `tests/anticheat-client.test.ts`:
1. `shouldBlockExamKeyEvent` blocks `F12`, `Ctrl+Shift+I`, `Ctrl+Shift+J`, `Ctrl+Shift+C`, `Ctrl+U`, `Ctrl+S`, `Ctrl+P`, `Ctrl+C`, `Ctrl+V`, `Ctrl+X`, and allows normal keys (`ArrowLeft`, `1`).
2. `isSignificantViewportShrink` returns `false` for minor ChromeOS bar changes (e.g. 1366x768 → 1366x740) and `true` for ChromeOS split-screen (1366x768 → 680x768).
3. `createViolationDebouncer(2000)` allows first call at `t=0`, suppresses calls at `t=500` and `t=1500`, and allows again at `t=2100`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/anticheat-client.test.ts`
Expected: FAIL with helper functions not found.

- [ ] **Step 3: Implement `AntiCheatGuard.tsx`, `LockOverlay.tsx`, `ExamRunner.tsx`, and `src/app/ujian/page.tsx`**

Key UI details:
- Entry gate overlay: *"Klik tombol di bawah untuk memulai ujian dalam mode Layar Penuh (Fullscreen)"* + shows the student's **Kode Lanjut 4-digit** prominently before and during exam in the top status bar so students note it down.
- Top bar: Student Name & Jenjang, **Kode Lanjut: XXXX**, **Peringatan Pelanggaran (e.g., 1/3, 2/3)**, server-synced countdown timer (`90:00`), and Submit button.
- Main area: Left/top subject tabs (5 mapel × 10 soal) + question number grid (answered/unanswered indicators), active question stem + `A–D` radio cards with `select-none`, Prev/Next buttons, auto-save status badge + retry queue if transient network drop occurs.
- If `lockedUntil > serverNow`: `LockOverlay` covers `fixed inset-0 z-50` with countdown `MM:SS`, explanation of 3x violation 1-minute lock, and once `00:00` is reached, automatically enables "Lanjutkan Ujian (Masuk Layar Penuh)" with zero admin approval needed.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/anticheat-client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/exam src/app/ujian/page.tsx tests/anticheat-client.test.ts
git commit -m "feat: add Chromebook anti-cheat guard, 60s lock overlay, and 50-question exam runner"
```

---

### Task 7: Admin API Routes (Auth, Bank Soal & DOCX Import, Tokens, Results & CSV Export, Monitor, Settings)

**Files:**
- Create: `src/app/api/admin/login/route.ts`, `src/app/api/admin/logout/route.ts`
- Create: `src/app/api/admin/questions/route.ts`, `src/app/api/admin/questions/[id]/route.ts`
- Create: `src/app/api/admin/questions/import-docx/route.ts`
- Create: `src/app/api/admin/tokens/route.ts`, `src/app/api/admin/tokens/[id]/route.ts`
- Create: `src/app/api/admin/results/route.ts`, `src/app/api/admin/results/[id]/route.ts`, `src/app/api/admin/results/export/route.ts`
- Create: `src/app/api/admin/monitor/route.ts`, `src/app/api/admin/sessions/[id]/action/route.ts`
- Create: `src/app/api/admin/settings/route.ts`
- Create: `src/lib/csv.ts`
- Test: `tests/admin-api.test.ts`

**Interfaces:**
- Consumes: `src/lib/auth.ts`, `src/lib/docx-parser.ts`, `src/lib/exam-engine.ts`, `src/db`
- Produces:
  - `toResultsCsv(rows: AdminResultRow[]): string` (UTF-8 BOM `\uFEFF`, CSV-injection-safe escaping for `=`, `+`, `-`, `@`)
  - All `/api/admin/**` endpoints returning `401` unless authenticated via `mumtaz_admin_session` cookie.

- [ ] **Step 1: Write the failing tests for admin authorization, DOCX import preview/save, CSV export, and session admin actions**

Create `tests/admin-api.test.ts` testing:
1. Unauthenticated call to `/api/admin/results` and `/api/admin/questions` returns `401`.
2. `toResultsCsv` prepends `\uFEFF`, includes total score + 5 subject score columns, and neutralizes formula injection (`=SUM(...)` prefixed safely).
3. `import-docx` handler validates `.docx` upload, returns parsed preview when `action: "preview"`, and persists into `questions` when `action: "commit"` (supporting both `"append"` and `"replace"`).
4. Token readiness summary reports whether each of the 5 subjects has `>= questionsPerSubject` active questions.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/admin-api.test.ts`
Expected: FAIL with modules not found.

- [ ] **Step 3: Implement `src/lib/csv.ts` and all `/api/admin/**` route handlers**

Ensure every route checks `requireAdminFromCookies()` first, uses `zod` validation, and `edit`/`delete` on `questions` performs safe archive (`isArchived = true`) when referenced by `sessionQuestions` (or creates a fresh active row on edit and archives the old row).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/admin-api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/csv.ts src/app/api/admin tests/admin-api.test.ts
git commit -m "feat: add authenticated admin APIs for DOCX import, tokens, results, CSV export, and monitor"
```

---

### Task 8: Admin Dashboard UI (`/admin`)

**Files:**
- Create: `src/app/admin/login/page.tsx`
- Create: `src/app/admin/layout.tsx`
- Create: `src/app/admin/page.tsx` (redirect or summary dashboard)
- Create: `src/app/admin/questions/page.tsx`, `src/components/admin/DocxImportPanel.tsx`
- Create: `src/app/admin/tokens/page.tsx`
- Create: `src/app/admin/results/page.tsx`, `src/components/admin/ResultDetailModal.tsx`
- Create: `src/app/admin/monitor/page.tsx`
- Create: `src/app/admin/settings/page.tsx`

**Interfaces:**
- Consumes: `/api/admin/**` endpoints
- Produces: Complete admin UI for managing questions, tokens, results, live monitor, and anti-cheat settings.

- [ ] **Step 1: Implement `/admin/login` and `/admin/layout.tsx`**

Server-side session guard in `/admin/layout.tsx` (redirect unauthenticated requests to `/admin/login`), clean sidebar navigation: **Ringkasan & Hasil Nilai**, **Bank Soal (.docx)**, **Token Ujian**, **Monitor Ujian**, **Pengaturan Anti-Cheat**, **Keluar**.

- [ ] **Step 2: Implement `/admin/questions` & `DocxImportPanel.tsx`**

Filter SMP/SMA + 5 mata pelajaran, manual add/edit/archive question modal, and `.docx` importer with two-step workflow:
1. Upload `.docx` → preview table showing every parsed question, inline editable fields for fixing typos (e.g. `C.!7` → `17`), warning badges on invalid rows, mode selector (`Tambah ke Bank Soal` / `Timpa Soal Mapel Ini`), and **Simpan ke Bank Soal**.

- [ ] **Step 3: Implement `/admin/tokens` & `/admin/settings`**

Token creation/toggle form showing live 5-subject readiness badges (e.g. `MTK: 25/10`, `IPAS: 25/10`) before activating a token. Settings page for `allowedIpPrefixes`, `violationsPerLock` (default `3`), and `lockDurationSeconds` (default `60`).

- [ ] **Step 4: Implement `/admin/results`, `ResultDetailModal.tsx`, and `/admin/monitor`**

- `/admin/results`: Filter by Jenjang (`SMP`/`SMA`), Token, search Nama/Asal Sekolah, sort by Skor Total, table displaying Total Skor + 5 mapel scores + pelanggaran, **Ekspor CSV** button, and **Detail** drawer showing all 50 question snapshots, student answers vs correct answers, and chronological violation logs.
- `/admin/monitor`: Auto-refreshing (5s polling) view of active/locked/submitted sessions, showing `resumeCode` (in case a student forgot theirs) and emergency buttons (*Reset Kunci Perangkat* / *Force Submit*).

- [ ] **Step 5: Verify TypeScript compilation & lint across admin UI**

Run: `npx tsc --noEmit`
Expected: 0 TypeScript errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/admin src/components/admin
git commit -m "feat: add admin dashboard UI for DOCX import, tokens, results, monitor, and settings"
```

---

### Task 9: Linux Online HTTPS Deployment Package & Full Verification

**Files:**
- Create: `Dockerfile`
- Create: `docker-compose.yml`
- Create: `deploy/Caddyfile`
- Create: `deploy/nginx.conf`
- Create: `deploy/setup-linux.sh`
- Create: `README.md`

**Interfaces:**
- Consumes: `next.config.ts` (`standalone`), `.env.example`
- Produces: Ready-to-run Linux production deployment (Docker Compose + Caddy automatic HTTPS, plus Nginx/PM2 alternative) and verified production build.

- [ ] **Step 1: Create `Dockerfile` and `docker-compose.yml`**

Multi-stage Node 22 Alpine `Dockerfile` building `next build` (`output: "standalone"`), creating `/app/data` volume mount for `mumtaz-cbt.db`, running as non-root user, and `docker-compose.yml` bundling `app` + optional `caddy` HTTPS reverse proxy service.

- [ ] **Step 2: Create `deploy/Caddyfile`, `deploy/nginx.conf`, `deploy/setup-linux.sh`, and `README.md`**

Include clear Indonesian deployment guide in `README.md` for running on the Linux server online with HTTPS (`Caddyfile` auto-Let's Encrypt SSL or `nginx.conf` + Certbot, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, plus `.env` local dev note `COOKIE_SECURE=false` for `http://localhost:3000` testing) and daily SQLite backup cron snippet.

- [ ] **Step 3: Run full test suite, TypeScript check, and production build**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: All unit/integration tests PASS, `tsc --noEmit` exits 0, `npm run build` succeeds and emits `.next/standalone`.

- [ ] **Step 4: Commit**

```bash
git add Dockerfile docker-compose.yml deploy README.md
git commit -m "docs: add Linux HTTPS Docker/Caddy/Nginx deployment setup and verify build"
```
