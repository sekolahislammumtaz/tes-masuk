import type { ExamSessionStatus } from "@/db/schema";
import {
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type SubjectCode,
} from "@/lib/constants";
import type { SubjectScoreSummary } from "@/lib/exam-engine";

export interface AdminResultRow {
  sessionId: number;
  studentName: string;
  originSchool: string;
  level: ExamLevel;
  tokenCode: string;
  tokenLabel: string;
  status: ExamSessionStatus;
  startedAt: number;
  submittedAt: number | null;
  violationCount: number;
  correctCount: number | null;
  totalQuestions: number;
  totalScore: number | null;
  subjectScores: Record<SubjectCode, SubjectScoreSummary> | null;
}

const CSV_HEADERS = [
  "Nama Lengkap",
  "Asal Sekolah",
  "Jenjang",
  "Kode Token",
  "Label Token",
  "Status",
  "Waktu Mulai",
  "Waktu Selesai",
  "Total Pelanggaran",
  "Benar",
  "Total Soal",
  "Skor Total",
  ...SUBJECTS.map((subject) => SUBJECT_LABELS[subject]),
];

const jakartaDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function formatTimestamp(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return "";
  }
  return jakartaDateFormatter.format(new Date(ms));
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '""';
  }
  const raw = String(value);
  // Neutralize Excel/Sheets formula injection by prefixing risky leading characters.
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Formats admin exam result rows into an Excel-safe UTF-8 BOM CSV string.
 */
export function toResultsCsv(rows: AdminResultRow[]): string {
  const lines: string[] = [CSV_HEADERS.map((header) => escapeCsvCell(header)).join(",")];

  for (const row of rows) {
    const subjectColumns = SUBJECTS.map((subject) => {
      const score = row.subjectScores?.[subject]?.score;
      return score ?? "";
    });

    const cells: Array<string | number | null> = [
      row.studentName,
      row.originSchool,
      row.level,
      row.tokenCode,
      row.tokenLabel,
      row.status === "SUBMITTED" ? "Selesai" : "Berjalan",
      formatTimestamp(row.startedAt),
      formatTimestamp(row.submittedAt),
      row.violationCount,
      row.correctCount ?? "",
      row.totalQuestions,
      row.totalScore ?? "",
      ...subjectColumns,
    ];

    lines.push(cells.map((cell) => escapeCsvCell(cell)).join(","));
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
