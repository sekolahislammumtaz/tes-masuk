"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  formatWibShort,
  SUBJECT_SHORT_LABELS,
} from "@/components/admin/formatters";
import {
  DEFAULT_QUESTIONS_PER_SUBJECT,
  LEVELS,
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type SubjectCode,
} from "@/lib/constants";

interface TokenReadiness {
  ready: boolean;
  counts: Record<SubjectCode, number>;
}

interface TokenItem {
  id: number;
  code: string;
  label: string;
  level: ExamLevel;
  durationMinutes: number;
  questionsPerSubject: number;
  isActive: boolean;
  expiresAt: number | null;
  createdAt: number;
  readiness: TokenReadiness;
}

function toDatetimeLocalValue(ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function generateTokenCode(level: ExamLevel): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `MUMTAZ-${level}-${suffix}`;
}

export default function AdminTokensPage() {
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [levelReadiness, setLevelReadiness] = useState<{
    SMP: TokenReadiness;
    SMA: TokenReadiness;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Create form state
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [level, setLevel] = useState<ExamLevel>("SMP");
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [questionsPerSubject, setQuestionsPerSubject] = useState(
    DEFAULT_QUESTIONS_PER_SUBJECT
  );
  const [expiresAtInput, setExpiresAtInput] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Edit modal state
  const [editingToken, setEditingToken] = useState<TokenItem | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editDuration, setEditDuration] = useState(90);
  const [editQps, setEditQps] = useState(10);
  const [editExpiresAt, setEditExpiresAt] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const loadTokens = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/admin/tokens", { cache: "no-store" });
      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        tokens?: TokenItem[];
        levelReadiness?: { SMP: TokenReadiness; SMA: TokenReadiness };
      };

      if (!response.ok || !data.ok || !data.tokens) {
        setNotice({ type: "error", text: data.message ?? "Gagal memuat daftar token." });
        return;
      }

      setTokens(data.tokens);
      if (data.levelReadiness) {
        setLevelReadiness(data.levelReadiness);
      }
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat memuat token." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  async function handleCreateToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setIsCreating(true);

    try {
      const expiresAt = expiresAtInput ? new Date(expiresAtInput).getTime() : null;
      const response = await fetch("/api/admin/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          label,
          level,
          durationMinutes: Number(durationMinutes),
          questionsPerSubject: Number(questionsPerSubject),
          isActive,
          expiresAt: expiresAt && Number.isFinite(expiresAt) ? expiresAt : null,
        }),
      });

      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        token?: TokenItem;
      };

      if (!response.ok || !data.ok) {
        setNotice({ type: "error", text: data.message ?? "Gagal membuat token." });
        return;
      }

      setCode("");
      setLabel("");
      setExpiresAtInput("");
      setNotice({
        type: "success",
        text: `Token ${data.token?.code ?? ""} berhasil dibuat.`,
      });
      await loadTokens();
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat membuat token." });
    } finally {
      setIsCreating(false);
    }
  }

  async function handleToggleActive(token: TokenItem) {
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/tokens/${token.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !token.isActive }),
      });

      const data = (await response.json()) as { ok: boolean; message?: string };
      if (!response.ok || !data.ok) {
        setNotice({
          type: "error",
          text: data.message ?? "Gagal mengubah status token.",
        });
        return;
      }

      setNotice({
        type: "success",
        text: `Token ${token.code} sekarang ${
          !token.isActive ? "diaktifkan" : "dinonaktifkan"
        }.`,
      });
      await loadTokens();
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat memperbarui token." });
    }
  }

  function openEditModal(token: TokenItem) {
    setEditingToken(token);
    setEditLabel(token.label);
    setEditDuration(token.durationMinutes);
    setEditQps(token.questionsPerSubject);
    setEditExpiresAt(toDatetimeLocalValue(token.expiresAt));
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingToken) return;
    setNotice(null);
    setIsSavingEdit(true);

    try {
      const expiresAt = editExpiresAt ? new Date(editExpiresAt).getTime() : null;
      const response = await fetch(`/api/admin/tokens/${editingToken.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: editLabel,
          durationMinutes: Number(editDuration),
          questionsPerSubject: Number(editQps),
          expiresAt: expiresAt && Number.isFinite(expiresAt) ? expiresAt : null,
        }),
      });

      const data = (await response.json()) as { ok: boolean; message?: string };
      if (!response.ok || !data.ok) {
        setNotice({ type: "error", text: data.message ?? "Gagal memperbarui token." });
        return;
      }

      setEditingToken(null);
      setNotice({ type: "success", text: `Token ${editingToken.code} diperbarui.` });
      await loadTokens();
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat menyimpan perubahan token." });
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleDeleteToken(token: TokenItem) {
    const confirmed = window.confirm(
      `Hapus token ${token.code} (${token.label})? Token yang sudah memiliki peserta tidak dapat dihapus.`
    );
    if (!confirmed) return;

    setNotice(null);
    try {
      const response = await fetch(`/api/admin/tokens/${token.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { ok: boolean; message?: string };
      if (!response.ok || !data.ok) {
        setNotice({ type: "error", text: data.message ?? "Gagal menghapus token." });
        return;
      }

      setNotice({ type: "success", text: `Token ${token.code} dihapus.` });
      await loadTokens();
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat menghapus token." });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Token Sesi Ujian</h1>
        <p className="text-sm text-slate-600 mt-1">
          Buat dan atur token ujian SMP &amp; SMA. Token aktif mensyaratkan kesiapan soal pada seluruh 5 mata pelajaran.
        </p>
      </div>

      {levelReadiness && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {LEVELS.map((lvl) => {
            const r = levelReadiness[lvl];
            return (
              <div
                key={lvl}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">
                    Kesiapan Bank Soal {lvl} (Default {DEFAULT_QUESTIONS_PER_SUBJECT}/mapel)
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.ready
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {r.ready ? "Siap Aktivasi" : "Belum Lengkap"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {SUBJECTS.map((subj) => {
                    const count = r.counts[subj];
                    const ok = count >= DEFAULT_QUESTIONS_PER_SUBJECT;
                    return (
                      <span
                        key={subj}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          ok
                            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                            : "border-rose-200 bg-rose-50 text-rose-800"
                        }`}
                      >
                        {SUBJECT_SHORT_LABELS[subj]}: {count}/{DEFAULT_QUESTIONS_PER_SUBJECT}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>
      )}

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

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h2 className="text-base font-bold text-slate-900">Buat Token Baru</h2>

        <form onSubmit={handleCreateToken} className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Kode Token
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                required
                minLength={3}
                maxLength={64}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="MUMTAZ-SMP-01"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono uppercase text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCode(generateTokenCode(level))}
                className="shrink-0 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                title="Buat kode acak"
              >
                Acak
              </button>
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Label Sesi
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Gelombang 1 - Ruang A"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Jenjang
            </label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as ExamLevel)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              {LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Durasi (Menit)
            </label>
            <input
              type="number"
              required
              min={5}
              max={300}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Soal / Mapel
            </label>
            <input
              type="number"
              required
              min={1}
              max={100}
              value={questionsPerSubject}
              onChange={(e) => setQuestionsPerSubject(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Batas Kadaluarsa (Opsional)
            </label>
            <input
              type="datetime-local"
              value={expiresAtInput}
              onChange={(e) => setExpiresAtInput(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-5 flex items-center pt-5">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              Aktifkan token segera setelah dibuat
            </label>
          </div>

          <div className="md:col-span-3 flex items-end justify-end">
            <button
              type="submit"
              disabled={isCreating}
              className="w-full md:w-auto rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
            >
              {isCreating ? "Menyimpan..." : "+ Buat Token"}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Daftar Token Ujian ({tokens.length})
          </h2>
          <button
            type="button"
            onClick={() => void loadTokens()}
            className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Muat ulang
          </button>
        </div>

        {isLoading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat token...</p>
        ) : tokens.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Belum ada token ujian yang dibuat.
          </p>
        ) : (
          <div className="space-y-3">
            {tokens.map((token) => {
              const isExpired =
                token.expiresAt !== null && token.expiresAt <= Date.now();

              return (
                <div
                  key={token.id}
                  className="rounded-xl border border-slate-200 p-4 space-y-3 hover:border-emerald-200 transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-mono font-bold text-amber-300">
                          {token.code}
                        </span>
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
                          {token.level}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            !token.isActive
                              ? "bg-slate-200 text-slate-700"
                              : isExpired
                              ? "bg-rose-100 text-rose-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {!token.isActive
                            ? "Nonaktif"
                            : isExpired
                            ? "Kadaluarsa"
                            : "Aktif"}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {token.label}
                        </span>
                      </div>

                      <p className="text-xs text-slate-500">
                        Durasi: <strong>{token.durationMinutes} menit</strong> &bull; Jumlah:{" "}
                        <strong>
                          {token.questionsPerSubject} soal/mapel ({token.questionsPerSubject * 5}{" "}
                          total)
                        </strong>{" "}
                        &bull; Kadaluarsa:{" "}
                        <strong>
                          {token.expiresAt ? formatWibShort(token.expiresAt) : "Tidak dibatasi"}
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(token)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                          token.isActive
                            ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                            : "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                        }`}
                      >
                        {token.isActive ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(token)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteToken(token)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mr-1">
                      Kesiapan Soal:
                    </span>
                    {SUBJECTS.map((subj) => {
                      const count = token.readiness.counts[subj];
                      const ok = count >= token.questionsPerSubject;
                      return (
                        <span
                          key={subj}
                          title={SUBJECT_LABELS[subj]}
                          className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                            ok
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-rose-50 text-rose-800 border border-rose-200"
                          }`}
                        >
                          {SUBJECT_SHORT_LABELS[subj]} {count}/{token.questionsPerSubject}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {editingToken && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                Edit Token {editingToken.code}
              </h3>
              <button
                type="button"
                onClick={() => setEditingToken(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Label Sesi
                </label>
                <input
                  type="text"
                  required
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    required
                    min={5}
                    max={300}
                    value={editDuration}
                    onChange={(e) => setEditDuration(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Soal / Mapel
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    value={editQps}
                    onChange={(e) => setEditQps(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Batas Kadaluarsa (Kosongkan untuk tanpa batas)
                </label>
                <input
                  type="datetime-local"
                  value={editExpiresAt}
                  onChange={(e) => setEditExpiresAt(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingToken(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  {isSavingEdit ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
