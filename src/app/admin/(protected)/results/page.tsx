"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatWibShort,
  SUBJECTS,
  SUBJECT_SHORT_LABELS,
} from "@/components/admin/formatters";
import ResultDetailModal from "@/components/admin/ResultDetailModal";
import { LEVELS, SUBJECT_LABELS, type ExamLevel, type SubjectCode } from "@/lib/constants";

interface TokenOption {
  id: number;
  code: string;
  label: string;
  level: ExamLevel;
}

interface SubjectScoreSummary {
  correct: number;
  total: number;
  score: number;
}

interface AdminResultItem {
  sessionId: number;
  studentName: string;
  originSchool: string;
  level: ExamLevel;
  tokenCode: string;
  tokenLabel: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  startedAt: number;
  submittedAt: number | null;
  violationCount: number;
  correctCount: number | null;
  totalQuestions: number;
  totalScore: number | null;
  subjectScores: Record<SubjectCode, SubjectScoreSummary> | null;
}

export default function AdminResultsPage() {
  const [level, setLevel] = useState<ExamLevel | "">("");
  const [tokenId, setTokenId] = useState("");
  const [status, setStatus] = useState<"" | "SUBMITTED" | "IN_PROGRESS">("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<"recent" | "score_desc" | "score_asc">("score_desc");

  const [tokens, setTokens] = useState<TokenOption[]>([]);
  const [results, setResults] = useState<AdminResultItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);

  useEffect(() => {
    async function fetchTokens() {
      try {
        const res = await fetch("/api/admin/tokens", { cache: "no-store" });
        const data = (await res.json()) as { ok: boolean; tokens?: TokenOption[] };
        if (res.ok && data.ok && data.tokens) {
          setTokens(data.tokens);
        }
      } catch {
        // Non-blocking for filter dropdown
      }
    }
    void fetchTokens();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const buildQueryString = useCallback(
    (searchValue: string) => {
      const params = new URLSearchParams();
      if (level) params.set("level", level);
      if (tokenId) params.set("tokenId", tokenId);
      if (status) params.set("status", status);
      if (searchValue.trim()) params.set("search", searchValue.trim());
      if (sort) params.set("sort", sort);
      return params.toString();
    },
    [level, tokenId, status, sort]
  );

  const loadResults = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const qs = buildQueryString(debouncedSearch);
        const response = await fetch(`/api/admin/results?${qs}`, {
          cache: "no-store",
          signal,
        });
        const data = (await response.json()) as {
          ok: boolean;
          message?: string;
          results?: AdminResultItem[];
        };

        if (signal?.aborted) return;

        if (!response.ok || !data.ok || !data.results) {
          setErrorMessage(data.message ?? "Gagal memuat hasil tes.");
          return;
        }
        setResults(data.results);
      } catch (err) {
        if ((err as Error)?.name === "AbortError" || signal?.aborted) {
          return;
        }
        setErrorMessage("Koneksi gagal saat memuat hasil tes.");
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [buildQueryString, debouncedSearch]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadResults(controller.signal);
    return () => controller.abort();
  }, [loadResults]);

  const exportUrl = `/api/admin/results/export?${buildQueryString(search)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hasil &amp; Rekap Nilai</h1>
          <p className="text-sm text-slate-600 mt-1">
            Evaluasi skor total dan per mata pelajaran seluruh peserta, tinjau lembar jawaban, dan ekspor CSV.
          </p>
        </div>

        <a
          href={exportUrl}
          className="inline-flex items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
        >
          Ekspor CSV (Excel)
        </a>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Jenjang
            </label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as ExamLevel | "")}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Semua Jenjang</option>
              {LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Token Sesi
            </label>
            <select
              value={tokenId}
              onChange={(e) => setTokenId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Semua Token</option>
              {tokens.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.code} ({t.level})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Status
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "" | "SUBMITTED" | "IN_PROGRESS")
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Semua Status</option>
              <option value="SUBMITTED">Selesai</option>
              <option value="IN_PROGRESS">Berjalan</option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Cari Peserta / Sekolah
            </label>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nama, asal sekolah, atau token..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Urutkan
            </label>
            <select
              value={sort}
              onChange={(e) =>
                setSort(e.target.value as "recent" | "score_desc" | "score_asc")
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="score_desc">Skor Tertinggi</option>
              <option value="score_asc">Skor Terendah</option>
              <option value="recent">Terbaru</option>
            </select>
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {errorMessage}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
          <span>
            Total: <strong className="text-slate-800">{results.length}</strong> peserta
          </span>
          <button
            type="button"
            onClick={() => void loadResults()}
            className="font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Muat ulang
          </button>
        </div>

        {isLoading ? (
          <p className="py-10 text-center text-sm text-slate-500">Memuat hasil tes...</p>
        ) : results.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada hasil peserta yang sesuai filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Peserta</th>
                  <th className="py-2.5 px-2 font-semibold">Jenjang</th>
                  <th className="py-2.5 px-2 font-semibold">Token</th>
                  <th className="py-2.5 px-2 font-semibold">Status</th>
                  <th className="py-2.5 px-2 text-right font-semibold">Skor Total</th>
                  {SUBJECTS.map((subj) => (
                    <th
                      key={subj}
                      title={SUBJECT_LABELS[subj]}
                      className="py-2.5 px-2 text-right font-semibold whitespace-nowrap"
                    >
                      {SUBJECT_SHORT_LABELS[subj]}
                    </th>
                  ))}
                  <th className="py-2.5 px-2 text-center font-semibold">Pelanggaran</th>
                  <th className="py-2.5 pl-2 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((row) => (
                  <tr key={row.sessionId} className="hover:bg-slate-50/80">
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-slate-900">{row.studentName}</p>
                      <p className="text-xs text-slate-500">{row.originSchool}</p>
                      <p className="text-[11px] text-slate-400">
                        Mulai {formatWibShort(row.startedAt)}
                      </p>
                    </td>
                    <td className="py-3 px-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {row.level}
                      </span>
                    </td>
                    <td className="py-3 px-2">
                      <span className="font-mono text-xs text-slate-800">{row.tokenCode}</span>
                    </td>
                    <td className="py-3 px-2">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                          row.status === "SUBMITTED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {row.status === "SUBMITTED" ? "Selesai" : "Berjalan"}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-right whitespace-nowrap">
                      {row.totalScore !== null ? (
                        <div>
                          <span className="font-bold text-emerald-800">
                            {row.totalScore.toFixed(2)}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {row.correctCount}/{row.totalQuestions}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    {SUBJECTS.map((subj) => {
                      const entry = row.subjectScores?.[subj];
                      return (
                        <td key={subj} className="py-3 px-2 text-right whitespace-nowrap">
                          {entry ? (
                            <div>
                              <span className="font-semibold text-slate-800">
                                {entry.score.toFixed(0)}
                              </span>
                              <p className="text-[10px] text-slate-400">
                                {entry.correct}/{entry.total}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-3 px-2 text-center">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                          row.violationCount > 0
                            ? "bg-amber-100 text-amber-900"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {row.violationCount}
                      </span>
                    </td>
                    <td className="py-3 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedSessionId(row.sessionId)}
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                      >
                        Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ResultDetailModal
        sessionId={selectedSessionId}
        onClose={() => setSelectedSessionId(null)}
      />
    </div>
  );
}
