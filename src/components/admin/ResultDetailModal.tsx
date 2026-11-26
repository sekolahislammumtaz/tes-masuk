"use client";

import { useEffect, useState } from "react";
import {
  formatWib,
  SUBJECTS,
  SUBJECT_LABELS,
  VIOLATION_LABELS,
} from "@/components/admin/formatters";
import type { ExamLevel, OptionKey, SubjectCode } from "@/lib/constants";

interface SubjectScoreSummary {
  correct: number;
  total: number;
  score: number;
}

interface SessionDetailResponse {
  ok: boolean;
  message?: string;
  session?: {
    id: number;
    tokenId: number;
    tokenCode: string;
    tokenLabel: string;
    level: ExamLevel;
    studentName: string;
    originSchool: string;
    resumeCode: string;
    status: "IN_PROGRESS" | "SUBMITTED";
    startedAt: number;
    expiresAt: number;
    submittedAt: number | null;
    violationCount: number;
    lockedUntil: number | null;
    totalScore: number | null;
    correctCount: number | null;
    totalQuestions: number;
    subjectScores: Record<SubjectCode, SubjectScoreSummary> | null;
    ipAddress: string;
    userAgent: string;
  };
  questions?: Array<{
    orderIndex: number;
    subject: SubjectCode;
    subjectLabel: string;
    questionText: string;
    options: Array<{ key: OptionKey; text: string }>;
    selectedOption: OptionKey | null;
    correctOption: OptionKey;
    isCorrect: boolean | null;
    answeredAt: number | null;
  }>;
  violations?: Array<{
    id: number;
    sessionId: number;
    type: string;
    detail: string | null;
    createdAt: number;
  }>;
}

interface ResultDetailModalProps {
  sessionId: number | null;
  onClose: () => void;
}

export default function ResultDetailModal({
  sessionId,
  onClose,
}: ResultDetailModalProps) {
  const [data, setData] = useState<SessionDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"questions" | "violations">("questions");
  const [subjectFilter, setSubjectFilter] = useState<SubjectCode | "ALL">("ALL");
  const [outcomeFilter, setOutcomeFilter] = useState<
    "ALL" | "CORRECT" | "WRONG" | "UNANSWERED"
  >("ALL");

  useEffect(() => {
    if (sessionId === null) {
      setData(null);
      return;
    }

    let active = true;
    setActiveTab("questions");
    setSubjectFilter("ALL");
    setOutcomeFilter("ALL");
    setErrorMessage(null);
    setIsLoading(true);

    async function fetchDetail() {
      try {
        const response = await fetch(`/api/admin/results/${sessionId}`, {
          cache: "no-store",
        });
        const payload = (await response.json()) as SessionDetailResponse;
        if (!active) return;

        if (!response.ok || !payload.ok) {
          setErrorMessage(payload.message ?? "Gagal memuat detail sesi ujian.");
          return;
        }
        setData(payload);
      } catch {
        if (active) {
          setErrorMessage("Koneksi gagal saat memuat detail peserta.");
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void fetchDetail();
    return () => {
      active = false;
    };
  }, [sessionId]);

  if (sessionId === null) return null;

  const session = data?.session;
  const allQuestions = data?.questions ?? [];
  const violations = data?.violations ?? [];

  const filteredQuestions = allQuestions.filter((q) => {
    if (subjectFilter !== "ALL" && q.subject !== subjectFilter) {
      return false;
    }
    const isAnswered = q.selectedOption !== null;
    const isCorrect = isAnswered && q.selectedOption === q.correctOption;
    if (outcomeFilter === "CORRECT") return isCorrect;
    if (outcomeFilter === "WRONG") return isAnswered && !isCorrect;
    if (outcomeFilter === "UNANSWERED") return !isAnswered;
    return true;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-6 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col max-h-[92vh]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 sm:px-6 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Detail Lembar Jawaban &amp; Log Pengawasan
            </p>
            <h2 id="result-detail-title" className="text-lg sm:text-xl font-bold text-slate-900">
              {session ? session.studentName : `Sesi #${sessionId}`}
            </h2>
            {session && (
              <p className="text-xs sm:text-sm text-slate-600">
                {session.originSchool} &bull; {session.level} &bull; Token:{" "}
                <span className="font-mono font-semibold">{session.tokenCode}</span> (
                {session.tokenLabel})
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Tutup
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {isLoading ? (
            <p className="py-12 text-center text-sm text-slate-500">
              Memuat detail jawaban dan riwayat pelanggaran...
            </p>
          ) : errorMessage ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {errorMessage}
            </div>
          ) : session ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <p className="text-xs font-semibold text-emerald-800">Skor Total</p>
                  <p className="text-2xl font-bold text-emerald-950 mt-1">
                    {session.totalScore !== null ? session.totalScore.toFixed(2) : "—"}
                  </p>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Benar: {session.correctCount ?? "—"} / {session.totalQuestions}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-slate-500">Status &amp; Kode Lanjut</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">
                    {session.status === "SUBMITTED" ? "Selesai" : "Sedang Berjalan"}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Kode Lanjut:{" "}
                    <span className="font-mono font-bold text-slate-900">
                      {session.resumeCode}
                    </span>
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-slate-500">Waktu Ujian</p>
                  <p className="text-xs text-slate-800 mt-1">
                    Mulai: <strong>{formatWib(session.startedAt)}</strong>
                  </p>
                  <p className="text-xs text-slate-800 mt-0.5">
                    Selesai:{" "}
                    <strong>
                      {session.submittedAt ? formatWib(session.submittedAt) : "Belum selesai"}
                    </strong>
                  </p>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="text-xs font-semibold text-amber-800">Pelanggaran &amp; IP</p>
                  <p className="text-2xl font-bold text-amber-950 mt-1">
                    {session.violationCount}
                  </p>
                  <p className="text-xs text-amber-900 mt-0.5 font-mono truncate">
                    IP: {session.ipAddress}
                  </p>
                </div>
              </div>

              {session.subjectScores && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {SUBJECTS.map((subj) => {
                    const s = session.subjectScores?.[subj];
                    return (
                      <div
                        key={subj}
                        className="rounded-xl border border-slate-200 bg-white p-3 text-center"
                      >
                        <p className="text-[11px] font-semibold text-slate-500 truncate">
                          {SUBJECT_LABELS[subj]}
                        </p>
                        <p className="text-lg font-bold text-slate-900 mt-0.5">
                          {s ? s.score.toFixed(1) : "—"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {s ? `${s.correct}/${s.total} benar` : ""}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("questions")}
                    className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer ${
                      activeTab === "questions"
                        ? "bg-emerald-700 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    Snapshot Soal ({allQuestions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("violations")}
                    className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer ${
                      activeTab === "violations"
                        ? "bg-amber-500 text-emerald-950"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    Timeline Pelanggaran ({violations.length})
                  </button>
                </div>

                {activeTab === "questions" && (
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={subjectFilter}
                      onChange={(e) =>
                        setSubjectFilter(e.target.value as SubjectCode | "ALL")
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      <option value="ALL">Semua Mapel</option>
                      {SUBJECTS.map((subj) => (
                        <option key={subj} value={subj}>
                          {SUBJECT_LABELS[subj]}
                        </option>
                      ))}
                    </select>
                    <select
                      value={outcomeFilter}
                      onChange={(e) =>
                        setOutcomeFilter(
                          e.target.value as "ALL" | "CORRECT" | "WRONG" | "UNANSWERED"
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      <option value="ALL">Semua Jawaban</option>
                      <option value="CORRECT">Benar</option>
                      <option value="WRONG">Salah</option>
                      <option value="UNANSWERED">Tidak Dijawab</option>
                    </select>
                  </div>
                )}
              </div>

              {activeTab === "questions" ? (
                <div className="space-y-3">
                  {filteredQuestions.map((q) => {
                    const isAnswered = q.selectedOption !== null;
                    const isCorrect = isAnswered && q.selectedOption === q.correctOption;
                    return (
                      <div
                        key={q.orderIndex}
                        className="rounded-xl border border-slate-200 p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-bold text-white">
                              No. {q.orderIndex + 1}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                              {q.subjectLabel}
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              !isAnswered
                                ? "bg-slate-100 text-slate-600"
                                : isCorrect
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {!isAnswered
                              ? "Kosong"
                              : isCorrect
                              ? "Benar"
                              : `Salah (Pilih ${q.selectedOption}, Kunci ${q.correctOption})`}
                          </span>
                        </div>

                        <p className="text-sm font-medium text-slate-900 whitespace-pre-line">
                          {q.questionText}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {q.options.map((opt) => {
                            const selected = q.selectedOption === opt.key;
                            const correct = q.correctOption === opt.key;
                            let cls = "border-slate-200 bg-slate-50/70 text-slate-700";
                            if (correct && selected) {
                              cls =
                                "border-emerald-400 bg-emerald-50 text-emerald-950 font-semibold";
                            } else if (correct) {
                              cls =
                                "border-emerald-300 bg-emerald-50/60 text-emerald-900 font-semibold";
                            } else if (selected) {
                              cls = "border-rose-300 bg-rose-50 text-rose-900 font-semibold";
                            }
                            return (
                              <div
                                key={opt.key}
                                className={`rounded-lg border px-3 py-1.5 flex items-start justify-between gap-2 ${cls}`}
                              >
                                <span>
                                  <strong>{opt.key}.</strong> {opt.text}
                                </span>
                                <span className="shrink-0 text-[10px] uppercase">
                                  {selected ? "Peserta" : ""}
                                  {selected && correct ? " / " : ""}
                                  {correct ? "Kunci" : ""}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  {filteredQuestions.length === 0 && (
                    <p className="py-6 text-center text-sm text-slate-500">
                      Tidak ada soal yang cocok dengan filter.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {violations.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500">
                      Tidak ada pelanggaran yang tercatat pada sesi ini.
                    </p>
                  ) : (
                    violations.map((v, idx) => (
                      <div
                        key={v.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/50 px-4 py-3 text-xs sm:text-sm"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-900">
                            #{idx + 1} &bull; {VIOLATION_LABELS[v.type] ?? v.type}
                          </p>
                          {v.detail && <p className="text-xs text-slate-600">{v.detail}</p>}
                        </div>
                        <span className="text-xs font-mono text-slate-600 shrink-0">
                          {formatWib(v.createdAt)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
