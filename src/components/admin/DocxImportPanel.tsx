"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  LEVELS,
  OPTION_KEYS,
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type OptionKey,
  type SubjectCode,
} from "@/lib/constants";

export interface DraftQuestion {
  tempId: string;
  sourceNumber: string | null;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionKey | "";
  warnings: string[];
  isValid: boolean;
}

interface DocxImportPanelProps {
  defaultLevel: ExamLevel;
  defaultSubject: SubjectCode;
  onCommitted: (level: ExamLevel, subject: SubjectCode) => void;
}

function revalidateDraft(draft: DraftQuestion): DraftQuestion {
  const questionText = draft.questionText;
  const optionMap: Record<OptionKey, string> = {
    A: draft.optionA.trim(),
    B: draft.optionB.trim(),
    C: draft.optionC.trim(),
    D: draft.optionD.trim(),
  };

  const warnings: string[] = [];
  let isValid = true;

  if (!questionText.trim()) {
    warnings.push("Teks soal kosong.");
    isValid = false;
  }

  const seenTexts = new Map<string, OptionKey[]>();
  for (const key of OPTION_KEYS) {
    const val = optionMap[key];
    if (!val) {
      warnings.push(`Opsi ${key} kosong atau tidak ditemukan.`);
      isValid = false;
      continue;
    }

    if (/[!?][0-9]|^!/.test(val)) {
      warnings.push(
        `Opsi ${key} mengandung karakter mencurigakan ("${val}"), periksa kemungkinan salah ketik.`
      );
    }

    const normalized = val.toLowerCase();
    const group = seenTexts.get(normalized);
    if (group) {
      group.push(key);
    } else {
      seenTexts.set(normalized, [key]);
    }
  }

  for (const keys of seenTexts.values()) {
    if (keys.length > 1) {
      warnings.push(`Teks opsi duplikat pada pilihan ${keys.join(" dan ")}.`);
    }
  }

  if (!OPTION_KEYS.includes(draft.correctOption as OptionKey)) {
    warnings.push("Kunci jawaban belum valid (harus A–D).");
    isValid = false;
  }

  return {
    ...draft,
    warnings,
    isValid,
  };
}

export default function DocxImportPanel({
  defaultLevel,
  defaultSubject,
  onCommitted,
}: DocxImportPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [level, setLevel] = useState<ExamLevel>(defaultLevel);
  const [subject, setSubject] = useState<SubjectCode>(defaultSubject);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [drafts, setDrafts] = useState<DraftQuestion[]>([]);
  const [totalBlocks, setTotalBlocks] = useState<number | null>(null);
  const [showOnlyWarnings, setShowOnlyWarnings] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const invalidCount = drafts.filter((d) => !d.isValid).length;
  const warningCount = drafts.filter((d) => d.warnings.length > 0).length;
  const validCount = drafts.length - invalidCount;

  const visibleDrafts = showOnlyWarnings
    ? drafts.filter((d) => !d.isValid || d.warnings.length > 0)
    : drafts;

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!selectedFile) {
      setErrorMessage("Pilih file .docx terlebih dahulu.");
      return;
    }

    setIsParsing(true);
    try {
      const formData = new FormData();
      formData.append("action", "preview");
      formData.append("file", selectedFile);

      const response = await fetch("/api/admin/questions/import-docx", {
        method: "POST",
        body: formData,
      });

      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        totalBlocks?: number;
        questions?: DraftQuestion[];
      };

      if (!response.ok || !data.ok || !data.questions) {
        setErrorMessage(data.message ?? "Gagal memparsing file .docx.");
        return;
      }

      setTotalBlocks(data.totalBlocks ?? null);
      setDrafts(data.questions.map(revalidateDraft));
      if (data.questions.length === 0) {
        setErrorMessage(
          "Tidak ada soal yang terdeteksi dari file .docx. Pastikan format nomor soal, opsi A–D, dan baris 'Jawaban: X' sesuai."
        );
      }
    } catch {
      setErrorMessage("Terjadi kesalahan jaringan saat mengunggah file .docx.");
    } finally {
      setIsParsing(false);
    }
  }

  function updateDraftField<K extends keyof DraftQuestion>(
    tempId: string,
    field: K,
    value: DraftQuestion[K]
  ) {
    setDrafts((prev) =>
      prev.map((d) =>
        d.tempId === tempId ? revalidateDraft({ ...d, [field]: value }) : d
      )
    );
  }

  function removeDraft(tempId: string) {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
  }

  function removeInvalidDrafts() {
    setDrafts((prev) => prev.filter((d) => d.isValid));
  }

  function clearPreview() {
    setDrafts([]);
    setTotalBlocks(null);
    setSelectedFile(null);
    setShowOnlyWarnings(false);
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleCommit() {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (drafts.length === 0) {
      setErrorMessage("Belum ada soal pada pratinjau untuk disimpan.");
      return;
    }
    if (invalidCount > 0) {
      setErrorMessage(
        `Masih terdapat ${invalidCount} soal tidak valid. Perbaiki atau hapus baris yang bermasalah sebelum menyimpan.`
      );
      return;
    }

    setIsCommitting(true);
    try {
      const response = await fetch("/api/admin/questions/import-docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit",
          level,
          subject,
          mode,
          questions: drafts.map((d) => ({
            questionText: d.questionText.trim(),
            optionA: d.optionA.trim(),
            optionB: d.optionB.trim(),
            optionC: d.optionC.trim(),
            optionD: d.optionD.trim(),
            correctOption: d.correctOption as OptionKey,
          })),
        }),
      });

      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        insertedCount?: number;
        archivedCount?: number;
      };

      if (!response.ok || !data.ok) {
        setErrorMessage(data.message ?? "Gagal menyimpan hasil impor soal.");
        return;
      }

      const inserted = data.insertedCount ?? drafts.length;
      const archived = data.archivedCount ?? 0;
      setSuccessMessage(
        `Berhasil mengimpor ${inserted} soal ke ${level} — ${SUBJECT_LABELS[subject]}${
          archived > 0 ? ` (${archived} soal aktif sebelumnya diarsipkan)` : ""
        }.`
      );
      clearPreview();
      onCommitted(level, subject);
    } catch {
      setErrorMessage("Terjadi kesalahan koneksi saat menyimpan soal.");
    } finally {
      setIsCommitting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-emerald-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Impor Bank Soal dari Word (.docx)
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Unggah berkas .docx, tinjau dan perbaiki salah ketik langsung pada pratinjau, lalu simpan.
          </p>
        </div>
        <span className="self-start sm:self-auto rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-800">
          Maks. 10 MB
        </span>
      </div>

      <form onSubmit={handlePreview} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-2">
          <label
            htmlFor="docx-level"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5"
          >
            Jenjang
          </label>
          <select
            id="docx-level"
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

        <div className="md:col-span-3">
          <label
            htmlFor="docx-subject"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5"
          >
            Mata Pelajaran
          </label>
          <select
            id="docx-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value as SubjectCode)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            {SUBJECTS.map((subj) => (
              <option key={subj} value={subj}>
                {SUBJECT_LABELS[subj]}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="docx-mode"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5"
          >
            Mode Simpan
          </label>
          <select
            id="docx-mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as "append" | "replace")}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            <option value="append">Tambah (Append)</option>
            <option value="replace">Ganti Bank Mapel (Replace)</option>
          </select>
        </div>

        <div className="md:col-span-4 flex flex-col sm:flex-row gap-2">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="docx-file"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5"
            >
              File .docx
            </label>
            <input
              ref={fileInputRef}
              id="docx-file"
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setSelectedFile(file);
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="block w-full text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-emerald-800 hover:file:bg-emerald-100 cursor-pointer"
            />
          </div>
          <button
            type="submit"
            disabled={isParsing || !selectedFile}
            className="shrink-0 self-end rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isParsing ? "Membaca..." : "Pratinjau"}
          </button>
        </div>
      </form>

      {mode === "replace" && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <strong>Perhatian Mode Replace:</strong> Saat disimpan, seluruh soal aktif pada jenjang{" "}
          <strong>{level}</strong> mapel <strong>{SUBJECT_LABELS[subject]}</strong> akan diarsipkan
          (snapshot sesi siswa lama tetap aman) lalu diganti dengan soal hasil impor ini.
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm text-rose-800 font-medium"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-900 font-medium"
        >
          {successMessage}
        </div>
      )}

      {drafts.length > 0 && (
        <div className="space-y-4 pt-2 border-t border-slate-200">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700">
                Terdeteksi {drafts.length} soal
                {totalBlocks !== null ? ` (${totalBlocks} baris blok)` : ""}
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
                {validCount} Valid
              </span>
              {warningCount > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800">
                  {warningCount} Peringatan
                </span>
              )}
              {invalidCount > 0 && (
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800">
                  {invalidCount} Belum Valid
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer mr-2">
                <input
                  type="checkbox"
                  checked={showOnlyWarnings}
                  onChange={(e) => setShowOnlyWarnings(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                Hanya yang bermasalah
              </label>

              {invalidCount > 0 && (
                <button
                  type="button"
                  onClick={removeInvalidDrafts}
                  className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  Hapus {invalidCount} Tidak Valid
                </button>
              )}

              <button
                type="button"
                onClick={clearPreview}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={handleCommit}
                disabled={isCommitting || invalidCount > 0 || drafts.length === 0}
                className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {isCommitting
                  ? "Menyimpan..."
                  : `Simpan ${drafts.length} Soal (${mode === "append" ? "Append" : "Replace"})`}
              </button>
            </div>
          </div>

          <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
            {visibleDrafts.map((draft, idx) => {
              const borderClass = !draft.isValid
                ? "border-rose-300 bg-rose-50/40"
                : draft.warnings.length > 0
                ? "border-amber-300 bg-amber-50/40"
                : "border-slate-200 bg-white";

              return (
                <div
                  key={draft.tempId}
                  className={`rounded-xl border p-4 space-y-3 ${borderClass}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-bold text-white">
                        #{draft.sourceNumber ?? idx + 1}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          draft.isValid
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {draft.isValid ? "Valid" : "Perlu Perbaikan"}
                      </span>
                      {draft.warnings.map((warn, wIdx) => (
                        <span
                          key={wIdx}
                          className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-medium text-amber-900"
                        >
                          {warn}
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeDraft(draft.tempId)}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                    >
                      Hapus Baris
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Teks Pertanyaan
                    </label>
                    <textarea
                      rows={2}
                      value={draft.questionText}
                      onChange={(e) =>
                        updateDraftField(draft.tempId, "questionText", e.target.value)
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {OPTION_KEYS.map((key) => {
                      const field = `option${key}` as
                        | "optionA"
                        | "optionB"
                        | "optionC"
                        | "optionD";
                      const isCorrect = draft.correctOption === key;
                      return (
                        <div key={key}>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Opsi {key} {isCorrect ? "(Kunci)" : ""}
                          </label>
                          <input
                            type="text"
                            value={draft[field]}
                            onChange={(e) =>
                              updateDraftField(draft.tempId, field, e.target.value)
                            }
                            className={`w-full rounded-lg border px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none ${
                              isCorrect
                                ? "border-emerald-400 bg-emerald-50/50"
                                : "border-slate-300 bg-white"
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="text-xs font-semibold text-slate-700">
                      Kunci Jawaban:
                    </label>
                    <select
                      value={draft.correctOption}
                      onChange={(e) =>
                        updateDraftField(
                          draft.tempId,
                          "correctOption",
                          e.target.value as OptionKey | ""
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="">-- Pilih Kunci --</option>
                      {OPTION_KEYS.map((key) => (
                        <option key={key} value={key}>
                          {key}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
