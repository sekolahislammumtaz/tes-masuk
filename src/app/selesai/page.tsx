import Link from "next/link";
import { ensureExamReady } from "@/lib/student-session";

export const dynamic = "force-dynamic";

export default function ExamCompletedPage() {
  ensureExamReady();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-emerald-950 via-emerald-900 to-slate-100 px-4 py-12">
      <main className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-xl text-center space-y-6">
        <div className="mx-auto h-16 w-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
          <svg
            aria-hidden="true"
            className="h-9 w-9"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
            Alhamdulillah
          </p>
          <h1 className="text-2xl font-bold text-slate-900">Ujian Telah Selesai</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Terima kasih telah mengikuti Tes Masuk SMP &amp; SMA Islam Mumtaz. Seluruh jawaban
            Anda telah tersimpan dengan aman di sistem.
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs sm:text-sm text-emerald-950">
          Hasil penilaian ujian dikelola oleh Panitia PPDB dan akan diinformasikan secara resmi
          oleh pihak sekolah. Silakan tinggalkan ruang ujian dengan tertib.
        </div>

        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
    </div>
  );
}
