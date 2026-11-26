"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ExamLevel } from "@/lib/constants";

interface JoinApiResponse {
  ok: boolean;
  code?: string;
  message?: string;
  resumeCode?: string;
  resumed?: boolean;
}

const LEVEL_OPTIONS: Array<{
  value: ExamLevel;
  title: string;
  subtitle: string;
}> = [
  {
    value: "SMP",
    title: "SMP Islam Mumtaz",
    subtitle: "Seleksi masuk jenjang Sekolah Menengah Pertama",
  },
  {
    value: "SMA",
    title: "SMA Islam Mumtaz",
    subtitle: "Seleksi masuk jenjang Sekolah Menengah Atas",
  },
];

export default function JoinExamForm() {
  const router = useRouter();
  const [level, setLevel] = useState<ExamLevel>("SMP");
  const [studentName, setStudentName] = useState("");
  const [originSchool, setOriginSchool] = useState("");
  const [tokenCode, setTokenCode] = useState("");
  const [resumeCode, setResumeCode] = useState("");
  const [needsResumeCode, setNeedsResumeCode] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/exam/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          level,
          studentName,
          originSchool,
          tokenCode,
          ...(needsResumeCode ? { resumeCode } : {}),
        }),
      });

      const data = (await response.json()) as JoinApiResponse;

      if (!response.ok || !data.ok) {
        if (response.status === 409 && data.code === "RESUME_CODE_REQUIRED") {
          setNeedsResumeCode(true);
          setErrorMessage(
            data.message ??
              "Sesi ujian Anda masih aktif di perangkat lain. Masukkan Kode Lanjut 4-digit untuk melanjutkan."
          );
          return;
        }

        setErrorMessage(data.message ?? "Gagal memulai ujian. Periksa kembali data Anda.");
        return;
      }

      router.push("/ujian");
      router.refresh();
    } catch {
      setErrorMessage("Terjadi gangguan koneksi ke server. Silakan coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleResetResumeStep() {
    setNeedsResumeCode(false);
    setResumeCode("");
    setErrorMessage(null);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div>
        <span className="block text-sm font-semibold text-slate-800 mb-2">
          Pilih Jenjang Tes Masuk
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Jenjang Tes Masuk">
          {LEVEL_OPTIONS.map((opt) => {
            const active = level === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={needsResumeCode || isSubmitting}
                onClick={() => setLevel(opt.value)}
                className={`text-left rounded-xl border p-4 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  active
                    ? "border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-600/20 shadow-sm"
                    : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-md bg-emerald-700 px-2.5 py-0.5 text-xs font-bold tracking-wide text-white">
                    {opt.value}
                  </span>
                  <span
                    className={`h-4 w-4 rounded-full border flex items-center justify-center ${
                      active ? "border-emerald-700 bg-emerald-700" : "border-slate-300 bg-white"
                    }`}
                  >
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                  </span>
                </div>
                <p className="mt-2 font-semibold text-slate-900">{opt.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">{opt.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label
            htmlFor="studentName"
            className="block text-sm font-semibold text-slate-800 mb-1.5"
          >
            Nama Lengkap Peserta
          </label>
          <input
            id="studentName"
            name="studentName"
            type="text"
            required
            autoComplete="name"
            disabled={needsResumeCode || isSubmitting}
            value={studentName}
            onChange={(e) => setStudentName(e.target.value)}
            placeholder="Contoh: Ahmad Fauzi"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-100 disabled:text-slate-600"
          />
        </div>

        <div>
          <label
            htmlFor="originSchool"
            className="block text-sm font-semibold text-slate-800 mb-1.5"
          >
            Asal Sekolah
          </label>
          <input
            id="originSchool"
            name="originSchool"
            type="text"
            required
            disabled={needsResumeCode || isSubmitting}
            value={originSchool}
            onChange={(e) => setOriginSchool(e.target.value)}
            placeholder={level === "SMP" ? "Contoh: SDIT Al-Hikmah" : "Contoh: SMPN 1 Jombang"}
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-100 disabled:text-slate-600"
          />
        </div>

        <div>
          <label
            htmlFor="tokenCode"
            className="block text-sm font-semibold text-slate-800 mb-1.5"
          >
            Token Ujian
          </label>
          <input
            id="tokenCode"
            name="tokenCode"
            type="text"
            required
            autoComplete="off"
            disabled={needsResumeCode || isSubmitting}
            value={tokenCode}
            onChange={(e) => setTokenCode(e.target.value.toUpperCase())}
            placeholder="Masukkan token dari panitia"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-mono tracking-wider uppercase text-slate-900 placeholder:normal-case placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-100 disabled:text-slate-600"
          />
        </div>

        {needsResumeCode && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-amber-950">
                  Verifikasi Kode Lanjut (4 Digit)
                </p>
                <p className="text-xs text-amber-800 mt-0.5">
                  Masukkan kode 4 digit yang tampil di layar ujian sebelumnya, atau minta pengawas membuka kunci perangkat Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetResumeStep}
                disabled={isSubmitting}
                className="text-xs font-medium text-amber-900 underline hover:text-amber-700 shrink-0 cursor-pointer"
              >
                Ubah Data
              </button>
            </div>
            <div>
              <label htmlFor="resumeCode" className="sr-only">
                Kode Lanjut 4-digit
              </label>
              <input
                id="resumeCode"
                name="resumeCode"
                type="text"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                autoFocus
                disabled={isSubmitting}
                value={resumeCode}
                onChange={(e) => setResumeCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="0000"
                className="w-full rounded-xl border border-amber-400 bg-white px-4 py-2.5 text-center text-lg font-mono font-bold tracking-[0.5em] text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          </div>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {errorMessage}
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
      >
        {isSubmitting
          ? "Memproses..."
          : needsResumeCode
            ? "Lanjutkan Ujian"
            : `Mulai Tes Masuk ${level}`}
      </button>
    </form>
  );
}
