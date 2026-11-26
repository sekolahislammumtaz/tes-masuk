"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import DocxImportPanel from "@/components/admin/DocxImportPanel";
import { formatWibShort } from "@/components/admin/formatters";
import {
  LEVELS,
  OPTION_KEYS,
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type OptionKey,
  type SubjectCode,
} from "@/lib/constants";

interface QuestionItem {
  id: number;
  level: ExamLevel;
  subject: SubjectCode;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionKey;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
}

interface QuestionFormState {
  level: ExamLevel;
  subject: SubjectCode;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionKey;
}

interface QuestionsManagerProps {
  initialLevel?: ExamLevel;
}

export default function QuestionsManager({ initialLevel }: QuestionsManagerProps) {
  const [filterLevel, setFilterLevel] = useState<ExamLevel | "">(initialLevel ?? "SMP");
  const [filterSubject, setFilterSubject] = useState<SubjectCode | "">("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showDocxPanel, setShowDocxPanel] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSavingModal, setIsSavingModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [formState, setFormState] = useState<QuestionFormState>({
    level: initialLevel ?? "SMP",
    subject: "MATEMATIKA",
    questionText: "",
    optionA: "",
    optionB: "",
    optionC: "",
    optionD: "",
    correctOption: "A",
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadQuestions = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      try {
        const params = new URLSearchParams();
        if (filterLevel) params.set("level", filterLevel);
        if (filterSubject) params.set("subject", filterSubject);
        if (includeArchived) params.set("includeArchived", "true");
        if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());

        const response = await fetch(`/api/admin/questions?${params.toString()}`, {
          cache: "no-store",
          signal,
        });
        const data = (await response.json()) as {
          ok: boolean;
          message?: string;
          questions?: QuestionItem[];
        };

        if (signal?.aborted) return;

        if (!response.ok || !data.ok || !data.questions) {
          setStatusNotice({
            type: "error",
            text: data.message ?? "Gagal memuat daftar soal.",
          });
          return;
        }

        setQuestions(data.questions);
      } catch (err) {
        if ((err as Error)?.name === "AbortError" || signal?.aborted) {
          return;
        }
        setStatusNotice({
          type: "error",
          text: "Koneksi gagal saat memuat bank soal.",
        });
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [filterLevel, filterSubject, includeArchived, debouncedSearch]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadQuestions(controller.signal);
    return () => controller.abort();
  }, [loadQuestions]);

  function openCreateModal() {
    setEditingId(null);
    setModalError(null);
    setFormState({
      level: filterLevel || "SMP",
      subject: filterSubject || "MATEMATIKA",
      questionText: "",
      optionA: "",
      optionB: "",
      optionC: "",
      optionD: "",
      correctOption: "A",
    });
    setIsModalOpen(true);
  }

  function openEditModal(item: QuestionItem) {
    setEditingId(item.id);
    setModalError(null);
    setFormState({
      level: item.level,
      subject: item.subject,
      questionText: item.questionText,
      optionA: item.optionA,
      optionB: item.optionB,
      optionC: item.optionC,
      optionD: item.optionD,
      correctOption: item.correctOption,
    });
    setIsModalOpen(true);
  }

  async function handleSaveQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setModalError(null);
    setIsSavingModal(true);

    try {
      const url =
        editingId === null
          ? "/api/admin/questions"
          : `/api/admin/questions/${editingId}`;
      const method = editingId === null ? "POST" : "PATCH";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formState),
      });

      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        archivedPreviousId?: number | null;
      };

      if (!response.ok || !data.ok) {
        setModalError(data.message ?? "Gagal menyimpan soal.");
        return;
      }

      setIsModalOpen(false);
      setStatusNotice({
        type: "success",
        text:
          editingId === null
            ? "Soal baru berhasil ditambahkan."
            : data.archivedPreviousId
            ? "Soal diperbarui (versi sebelumnya diarsipkan untuk menjaga riwayat ujian siswa)."
            : "Perubahan soal berhasil disimpan.",
      });
      await loadQuestions();
    } catch {
      setModalError("Gagal terhubung ke server.");
    } finally {
      setIsSavingModal(false);
    }
  }

  async function handleDeleteOrArchive(item: QuestionItem) {
    const confirmed = window.confirm(
      `Hapus atau arsipkan soal #${item.id} (${item.level} — ${SUBJECT_LABELS[item.subject]})?`
    );
    if (!confirmed) return;

    setStatusNotice(null);
    try {
      const response = await fetch(`/api/admin/questions/${item.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        archived?: boolean;
        deleted?: boolean;
      };

      if (!response.ok || !data.ok) {
        setStatusNotice({
          type: "error",
          text: data.message ?? "Gagal menghapus soal.",
        });
        return;
      }

      setStatusNotice({
        type: "success",
        text: data.archived
          ? `Soal #${item.id} pernah dipakai di sesi ujian sehingga diarsipkan.`
          : `Soal #${item.id} berhasil dihapus permanen.`,
      });
      await loadQuestions();
    } catch {
      setStatusNotice({
        type: "error",
        text: "Koneksi gagal saat menghapus soal.",
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manajemen Bank Soal</h1>
          <p className="text-sm text-slate-600 mt-1">
            Kelola soal SMP &amp; SMA untuk 5 mata pelajaran wajib atau impor dari berkas Word (.docx).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowDocxPanel((prev) => !prev)}
            className={`rounded-xl border px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              showDocxPanel
                ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {showDocxPanel ? "Tutup Panel Impor .docx" : "Impor dari .docx"}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors cursor-pointer"
          >
            + Tambah Soal Manual
          </button>
        </div>
      </div>

      {showDocxPanel && (
        <DocxImportPanel
          defaultLevel={filterLevel || "SMP"}
          defaultSubject={filterSubject || "MATEMATIKA"}
          onCommitted={(committedLevel, committedSubject) => {
            if (committedLevel === filterLevel && committedSubject === filterSubject) {
              void loadQuestions();
            } else {
              setFilterLevel(committedLevel);
              setFilterSubject(committedSubject);
            }
          }}
        />
      )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium ${
            statusNotice.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {statusNotice.text}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label
              htmlFor="filter-level"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
            >
              Jenjang
            </label>
            <select
              id="filter-level"
              value={filterLevel}
              onChange={(e) => setFilterLevel(e.target.value as ExamLevel | "")}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Semua Jenjang</option>
              {LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="filter-subject"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
            >
              Mata Pelajaran
            </label>
            <select
              id="filter-subject"
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value as SubjectCode | "")}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Semua Mata Pelajaran</option>
              {SUBJECTS.map((subj) => (
                <option key={subj} value={subj}>
                  {SUBJECT_LABELS[subj]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="filter-search"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
            >
              Cari Teks Soal
            </label>
            <input
              id="filter-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Kata kunci pertanyaan..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2 flex items-center justify-between md:justify-end h-10">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              Sertakan Arsip
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
          <span>
            Menampilkan <strong className="text-slate-800">{questions.length}</strong> soal
          </span>
          <button
            type="button"
            onClick={() => void loadQuestions()}
            className="font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Muat ulang
          </button>
        </div>

        {isLoading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Memuat daftar soal...
          </div>
        ) : questions.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Belum ada soal untuk filter yang dipilih. Tambahkan soal manual atau impor dari file .docx.
          </div>
        ) : (
          <div className="space-y-3">
            {questions.map((item) => (
              <article
                key={item.id}
                className={`rounded-xl border p-4 transition-colors ${
                  item.isArchived
                    ? "border-slate-200 bg-slate-50/70 opacity-75"
                    : "border-slate-200 bg-white hover:border-emerald-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-bold text-white">
                      #{item.id}
                    </span>
                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                      {item.level}
                    </span>
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      {SUBJECT_LABELS[item.subject]}
                    </span>
                    {item.isArchived && (
                      <span className="rounded-md bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        Diarsipkan
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400">
                      Diperbarui {formatWibShort(item.updatedAt)}
                    </span>
                  </div>

                  {!item.isArchived && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteOrArchive(item)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        Hapus / Arsip
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-2.5 text-sm font-medium text-slate-900 whitespace-pre-line">
                  {item.questionText}
                </p>

                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {OPTION_KEYS.map((optKey) => {
                    const text = item[`option${optKey}`];
                    const isKey = item.correctOption === optKey;
                    return (
                      <div
                        key={optKey}
                        className={`rounded-lg border px-3 py-1.5 flex items-start gap-2 ${
                          isKey
                            ? "border-emerald-300 bg-emerald-50 text-emerald-950 font-semibold"
                            : "border-slate-200 bg-slate-50/70 text-slate-700"
                        }`}
                      >
                        <span className="font-bold shrink-0">{optKey}.</span>
                        <span className="whitespace-pre-line">{text}</span>
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="question-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
        >
          <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="question-modal-title" className="text-lg font-bold text-slate-900">
                {editingId === null ? "Tambah Soal Baru" : `Edit Soal #${editingId}`}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jenjang
                  </label>
                  <select
                    value={formState.level}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        level: e.target.value as ExamLevel,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mata Pelajaran
                  </label>
                  <select
                    value={formState.subject}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        subject: e.target.value as SubjectCode,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>
                        {SUBJECT_LABELS[subj]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kunci Jawaban
                  </label>
                  <select
                    value={formState.correctOption}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        correctOption: e.target.value as OptionKey,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                  >
                    {OPTION_KEYS.map((key) => (
                      <option key={key} value={key}>
                        Opsi {key}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Teks Soal
                </label>
                <textarea
                  required
                  rows={3}
                  value={formState.questionText}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, questionText: e.target.value }))
                  }
                  placeholder="Tulis pertanyaan di sini..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {OPTION_KEYS.map((key) => {
                  const field = `option${key}` as
                    | "optionA"
                    | "optionB"
                    | "optionC"
                    | "optionD";
                  return (
                    <div key={key}>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Opsi {key}
                      </label>
                      <input
                        type="text"
                        required
                        value={formState[field]}
                        onChange={(e) =>
                          setFormState((prev) => ({ ...prev, [field]: e.target.value }))
                        }
                        placeholder={`Jawaban ${key}`}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs sm:text-sm text-rose-800 font-medium"
                >
                  {modalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingModal}
                  className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  {isSavingModal ? "Menyimpan..." : "Simpan Soal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
