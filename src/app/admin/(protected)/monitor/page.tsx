"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatRemainingDuration,
  formatWibShort,
} from "@/components/admin/formatters";
import { LEVELS, type ExamLevel } from "@/lib/constants";

interface TokenOption {
  id: number;
  code: string;
  label: string;
  level: ExamLevel;
}

interface MonitorSession {
  id: number;
  tokenId: number;
  tokenCode: string;
  tokenLabel: string;
  level: ExamLevel;
  studentName: string;
  originSchool: string;
  resumeCode: string;
  takeoverUnlocked: boolean;
  status: "IN_PROGRESS" | "SUBMITTED";
  startedAt: number;
  expiresAt: number;
  submittedAt: number | null;
  violationCount: number;
  lockedUntil: number | null;
  ipAddress: string;
  isLocked: boolean;
  answeredCount: number;
  totalQuestions: number;
}

export default function AdminMonitorPage() {
  const [level, setLevel] = useState<ExamLevel | "">("");
  const [tokenId, setTokenId] = useState("");
  const [status, setStatus] = useState<"" | "IN_PROGRESS" | "SUBMITTED">("IN_PROGRESS");
  const [searchText, setSearchText] = useState("");
  const [autoPoll, setAutoPoll] = useState(true);

  const [tokens, setTokens] = useState<TokenOption[]>([]);
  const [sessions, setSessions] = useState<MonitorSession[]>([]);
  const [serverNow, setServerNow] = useState<number>(Date.now());
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busySessionId, setBusySessionId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    async function fetchTokens() {
      try {
        const res = await fetch("/api/admin/tokens", { cache: "no-store" });
        const data = (await res.json()) as { ok: boolean; tokens?: TokenOption[] };
        if (res.ok && data.ok && data.tokens) {
          setTokens(data.tokens);
        }
      } catch {
        // Non-blocking
      }
    }
    void fetchTokens();
  }, []);

  const fetchMonitor = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      try {
        const params = new URLSearchParams();
        if (level) params.set("level", level);
        if (tokenId) params.set("tokenId", tokenId);
        if (status) params.set("status", status);

        const response = await fetch(`/api/admin/monitor?${params.toString()}`, {
          cache: "no-store",
        });
        const data = (await response.json()) as {
          ok: boolean;
          message?: string;
          serverNow?: number;
          sessions?: MonitorSession[];
        };

        if (!response.ok || !data.ok || !data.sessions) {
          setNotice({
            type: "error",
            text: data.message ?? "Gagal memperbarui data monitor.",
          });
          return;
        }

        setSessions(data.sessions);
        setServerNow(data.serverNow ?? Date.now());
        setLastUpdatedAt(Date.now());
      } catch {
        setNotice({ type: "error", text: "Koneksi gagal saat memuat monitor sesi." });
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [level, tokenId, status]
  );

  useEffect(() => {
    void fetchMonitor(false);
  }, [fetchMonitor]);

  useEffect(() => {
    if (!autoPoll) return;
    const timer = window.setInterval(() => {
      void fetchMonitor(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoPoll, fetchMonitor]);

  async function handleAction(
    session: MonitorSession,
    action: "RESET_LOCK" | "FORCE_SUBMIT"
  ) {
    if (action === "FORCE_SUBMIT") {
      const ok = window.confirm(
        `Force Submit ujian atas nama ${session.studentName}? Jawaban tersimpan akan langsung dinilai dan sesi ditutup.`
      );
      if (!ok) return;
    }

    setBusySessionId(session.id);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/sessions/${session.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      const data = (await response.json()) as { ok: boolean; message?: string };
      if (!response.ok || !data.ok) {
        setNotice({
          type: "error",
          text: data.message ?? "Gagal menjalankan aksi sesi.",
        });
        return;
      }

      setNotice({
        type: "success",
        text:
          action === "RESET_LOCK"
            ? `Kunci perangkat untuk ${session.studentName} berhasil direset.`
            : `Ujian ${session.studentName} berhasil di-Force Submit.`,
      });
      await fetchMonitor(true);
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat mengirim perintah ke server." });
    } finally {
      setBusySessionId(null);
    }
  }

  const query = searchText.trim().toLowerCase();
  const visibleSessions = query
    ? sessions.filter(
        (s) =>
          s.studentName.toLowerCase().includes(query) ||
          s.originSchool.toLowerCase().includes(query) ||
          s.resumeCode.toLowerCase().includes(query) ||
          s.tokenCode.toLowerCase().includes(query)
      )
    : sessions;

  const runningCount = visibleSessions.filter(
    (s) => s.status === "IN_PROGRESS" && !s.isLocked
  ).length;
  const lockedCount = visibleSessions.filter((s) => s.isLocked).length;
  const submittedCount = visibleSessions.filter((s) => s.status === "SUBMITTED").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Live Monitor Sesi Ujian</h1>
          <p className="text-sm text-slate-600 mt-1">
            Pantau peserta aktif, kode lanjut 4-digit, pelanggaran anti-curang, reset kunci perangkat, dan force submit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoPoll((prev) => !prev)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              autoPoll
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : "border-slate-300 bg-white text-slate-700"
            }`}
          >
            {autoPoll ? "Auto-Refresh 5 dtk: ON" : "Auto-Refresh: OFF"}
          </button>
          <button
            type="button"
            onClick={() => void fetchMonitor(false)}
            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
          >
            Refresh Sekarang
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        <span className="rounded-full bg-white border border-slate-200 px-3 py-1 font-semibold text-slate-700">
          Ditampilkan: {visibleSessions.length}
        </span>
        <span className="rounded-full bg-emerald-100 px-3 py-1 font-semibold text-emerald-900">
          Berjalan: {runningCount}
        </span>
        <span className="rounded-full bg-rose-100 px-3 py-1 font-semibold text-rose-900">
          Terkunci: {lockedCount}
        </span>
        <span className="rounded-full bg-slate-200 px-3 py-1 font-semibold text-slate-800">
          Selesai: {submittedCount}
        </span>
        {lastUpdatedAt && (
          <span className="text-slate-500 ml-auto">
            Terakhir diperbarui: {formatWibShort(lastUpdatedAt)}
          </span>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium ${
            notice.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {notice.text}
        </div>
      )}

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

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Status Sesi
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "" | "IN_PROGRESS" | "SUBMITTED")
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Semua Status</option>
              <option value="IN_PROGRESS">Sedang Berjalan</option>
              <option value="SUBMITTED">Selesai</option>
            </select>
          </div>

          <div className="lg:col-span-4">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Cari Peserta / Kode Lanjut
            </label>
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Nama, sekolah, atau kode 4-digit..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        {isLoading ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Memuat data sesi ujian...
          </p>
        ) : visibleSessions.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada sesi peserta yang cocok dengan filter saat ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Peserta</th>
                  <th className="py-2.5 px-2 font-semibold">Jenjang / Token</th>
                  <th className="py-2.5 px-2 font-semibold">Kode Lanjut</th>
                  <th className="py-2.5 px-2 font-semibold">Status</th>
                  <th className="py-2.5 px-2 font-semibold">Progres &amp; Sisa Waktu</th>
                  <th className="py-2.5 px-2 text-center font-semibold">Pelanggaran</th>
                  <th className="py-2.5 pl-2 text-right font-semibold">Tindakan Pengawas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleSessions.map((s) => {
                  const remainingMs = s.expiresAt - serverNow;
                  const lockRemainingMs = s.lockedUntil ? s.lockedUntil - serverNow : 0;
                  const isBusy = busySessionId === s.id;

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-slate-900">{s.studentName}</p>
                        <p className="text-xs text-slate-500">{s.originSchool}</p>
                        <p className="text-[11px] font-mono text-slate-400">
                          IP: {s.ipAddress}
                        </p>
                      </td>
                      <td className="py-3 px-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
                          {s.level}
                        </span>
                        <p className="font-mono text-xs text-slate-700 mt-1">
                          {s.tokenCode}
                        </p>
                      </td>
                      <td className="py-3 px-2">
                        <span className="inline-flex rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-amber-300">
                          {s.resumeCode}
                        </span>
                      </td>
                      <td className="py-3 px-2 space-y-1">
                        {s.status === "SUBMITTED" ? (
                          <span className="inline-flex rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                            Selesai
                          </span>
                        ) : s.isLocked ? (
                          <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                            Terkunci ({formatRemainingDuration(lockRemainingMs)})
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                            Berjalan
                          </span>
                        )}

                        {s.status === "IN_PROGRESS" && s.takeoverUnlocked && (
                          <p className="text-[11px] font-medium text-amber-700">
                            Kunci perangkat direset
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-2">
                        <p className="font-semibold text-slate-800">
                          {s.answeredCount}/{s.totalQuestions} terjawab
                        </p>
                        <p className="text-xs text-slate-500 font-mono">
                          {s.status === "SUBMITTED"
                            ? `Selesai ${formatWibShort(s.submittedAt)}`
                            : remainingMs > 0
                            ? `Sisa ${formatRemainingDuration(remainingMs)}`
                            : "Waktu habis"}
                        </p>
                      </td>
                      <td className="py-3 px-2 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            s.violationCount > 0
                              ? "bg-amber-100 text-amber-900"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {s.violationCount}
                        </span>
                      </td>
                      <td className="py-3 pl-2 text-right">
                        {s.status === "IN_PROGRESS" ? (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(s, "RESET_LOCK")}
                              className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                            >
                              Reset Kunci Perangkat
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(s, "FORCE_SUBMIT")}
                              className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                            >
                              Force Submit
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Terkumpul</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
