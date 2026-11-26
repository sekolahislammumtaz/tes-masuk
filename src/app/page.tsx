import Link from "next/link";
import JoinExamForm from "@/components/student/JoinExamForm";
import { ensureExamReady } from "@/lib/student-session";

export const dynamic = "force-dynamic";

export default function HomePage() {
  ensureExamReady();

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-emerald-950 via-emerald-900 to-slate-100">
      <header className="border-b border-emerald-800/60 bg-emerald-950/60 backdrop-blur-sm">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300 font-bold text-lg">
              M
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">
                Seleksi Penerimaan Peserta Didik Baru
              </p>
              <h1 className="text-base sm:text-lg font-bold text-white leading-tight">
                SMP &amp; SMA Islam Mumtaz
              </h1>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center rounded-full border border-emerald-700 bg-emerald-900/80 px-3 py-1 text-xs font-medium text-emerald-100">
            Computer-Based Test (CBT)
          </span>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-5 text-white space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-amber-200 border border-white/15">
            <span>Bismillahirrahmanirrahim</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug">
            Selamat Datang Calon Peserta Didik Baru Islam Mumtaz
          </h2>
          <p className="text-sm sm:text-base text-emerald-100/90 leading-relaxed">
            Silakan pilih jenjang tujuan (<strong className="text-white">SMP</strong> atau{" "}
            <strong className="text-white">SMA</strong>), lengkapi identitas diri sesuai formulir
            pendaftaran, lalu masukkan token ujian dari panitia.
          </p>

          <div className="rounded-2xl border border-emerald-700/70 bg-emerald-950/50 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-amber-300">Tata Tertib Ujian</h3>
            <ul className="space-y-2 text-xs sm:text-sm text-emerald-100/90 list-disc list-inside">
              <li>Materi tes terdiri dari 5 bidang studi (Matematika, B. Indonesia, B. Inggris, IPAS, dan Agama Islam).</li>
              <li>Ujian berjalan dalam mode layar penuh; hindari berpindah tab atau keluar dari layar ujian.</li>
              <li>Catat <strong>Kode Lanjut 4-digit</strong> yang muncul di layar untuk berjaga-jaga jika koneksi terputus.</li>
              <li>Hasil tes dievaluasi otomatis dan diumumkan resmi oleh Panitia PPDB.</li>
            </ul>
          </div>
        </section>

        <section className="lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xl shadow-emerald-950/20">
            <div className="mb-6 pb-4 border-b border-slate-100">
              <h3 className="text-xl font-bold text-slate-900">Masuk Ruang Ujian</h3>
              <p className="text-sm text-slate-600 mt-1">
                Pastikan nama dan asal sekolah ditulis dengan benar sebelum memulai.
              </p>
            </div>
            <JoinExamForm />
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white/90 py-4 px-4 sm:px-6">
        <div className="mx-auto max-w-5xl flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <p>&copy; {new Date().getFullYear()} CBT Seleksi Masuk SMP &amp; SMA Islam Mumtaz</p>
          <Link
            href="/admin/login"
            className="text-slate-500 hover:text-emerald-700 underline underline-offset-4 transition-colors"
          >
            Login Admin / Pengawas
          </Link>
        </div>
      </footer>
    </div>
  );
}
