import { desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/db";
import { examSessions, examTokens } from "@/db/schema";
import { ensureAdminReady } from "@/lib/admin-session";
import {
  DEFAULT_QUESTIONS_PER_SUBJECT,
  LEVELS,
  SUBJECTS,
  SUBJECT_LABELS,
} from "@/lib/constants";
import { getTokenReadiness } from "@/lib/exam-engine";

export const dynamic = "force-dynamic";

export default function AdminOverviewPage() {
  ensureAdminReady();
  const db = getDb();
  const now = Date.now();

  const smpReadiness = getTokenReadiness("SMP", DEFAULT_QUESTIONS_PER_SUBJECT);
  const smaReadiness = getTokenReadiness("SMA", DEFAULT_QUESTIONS_PER_SUBJECT);

  const smpTotal = SUBJECTS.reduce((sum, s) => sum + smpReadiness.counts[s], 0);
  const smaTotal = SUBJECTS.reduce((sum, s) => sum + smaReadiness.counts[s], 0);

  const tokens = db.select().from(examTokens).all();
  const activeTokens = tokens.filter(
    (t) => t.isActive && (t.expiresAt === null || t.expiresAt > now)
  );

  const sessionStats = db
    .select({
      status: examSessions.status,
      total: sql<number>`count(*)`,
    })
    .from(examSessions)
    .groupBy(examSessions.status)
    .all();

  let inProgressCount = 0;
  let submittedCount = 0;
  for (const row of sessionStats) {
    if (row.status === "IN_PROGRESS") inProgressCount = Number(row.total);
    if (row.status === "SUBMITTED") submittedCount = Number(row.total);
  }

  const lockedRow = db
    .select({ total: sql<number>`count(*)` })
    .from(examSessions)
    .where(
      sql`${examSessions.status} = 'IN_PROGRESS' AND ${examSessions.lockedUntil} IS NOT NULL AND ${examSessions.lockedUntil} > ${now}`
    )
    .get();
  const lockedCount = Number(lockedRow?.total ?? 0);

  const recentSessions = db
    .select({
      id: examSessions.id,
      studentName: examSessions.studentName,
      originSchool: examSessions.originSchool,
      level: examSessions.level,
      status: examSessions.status,
      totalScore: examSessions.totalScore,
      violationCount: examSessions.violationCount,
      tokenCode: examTokens.code,
    })
    .from(examSessions)
    .innerJoin(examTokens, eq(examSessions.tokenId, examTokens.id))
    .orderBy(desc(examSessions.startedAt), desc(examSessions.id))
    .limit(6)
    .all();

  const levelSummaries = [
    { level: LEVELS[0], total: smpTotal, readiness: smpReadiness },
    { level: LEVELS[1], total: smaTotal, readiness: smaReadiness },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Ringkasan Panel Admin</h1>
          <p className="text-sm text-slate-600 mt-1">
            Pantau kesiapan bank soal SMP &amp; SMA, token aktif, dan progres peserta ujian.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/questions"
            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
          >
            Kelola &amp; Impor Soal
          </Link>
          <Link
            href="/admin/tokens"
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Buat Token Ujian
          </Link>
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Bank Soal SMP (Aktif)
          </p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-bold text-slate-900">{smpTotal}</span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                smpReadiness.ready
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {smpReadiness.ready ? "Siap (5×10)" : "Belum Lengkap"}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Minimal {DEFAULT_QUESTIONS_PER_SUBJECT} soal aktif per mapel.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Bank Soal SMA (Aktif)
          </p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-bold text-slate-900">{smaTotal}</span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                smaReadiness.ready
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {smaReadiness.ready ? "Siap (5×10)" : "Belum Lengkap"}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Minimal {DEFAULT_QUESTIONS_PER_SUBJECT} soal aktif per mapel.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Token Ujian Aktif
          </p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-bold text-slate-900">{activeTokens.length}</span>
            <span className="text-xs text-slate-500">dari {tokens.length} token</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            <Link href="/admin/tokens" className="text-emerald-700 font-medium hover:underline">
              Kelola token sesi &rarr;
            </Link>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Peserta Selesai
          </p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-3xl font-bold text-slate-900">{submittedCount}</span>
            <span className="text-xs text-slate-600">
              {inProgressCount} berjalan{lockedCount > 0 ? ` (${lockedCount} terkunci)` : ""}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            <Link href="/admin/results" className="text-emerald-700 font-medium hover:underline">
              Lihat hasil &amp; ekspor CSV &rarr;
            </Link>
          </p>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {levelSummaries.map(({ level, readiness }) => (
          <div
            key={level}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Kesiapan Bank Soal {level}
                </h2>
                <p className="text-xs text-slate-500">
                  Target default {DEFAULT_QUESTIONS_PER_SUBJECT} soal per mata pelajaran
                </p>
              </div>
              <Link
                href={`/admin/questions?level=${level}`}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Buka Bank Soal &rarr;
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SUBJECTS.map((subject) => {
                const count = readiness.counts[subject];
                const ok = count >= DEFAULT_QUESTIONS_PER_SUBJECT;
                return (
                  <div
                    key={subject}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm ${
                      ok
                        ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                        : "border-amber-200 bg-amber-50/70 text-amber-950"
                    }`}
                  >
                    <span className="font-medium truncate mr-2">
                      {SUBJECT_LABELS[subject]}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
                        ok
                          ? "bg-emerald-200/80 text-emerald-900"
                          : "bg-amber-200/80 text-amber-900"
                      }`}
                    >
                      {count}/{DEFAULT_QUESTIONS_PER_SUBJECT}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Aktivitas Peserta Terbaru</h2>
            <p className="text-xs text-slate-500">
              6 sesi ujian terakhir yang masuk atau selesai dikerjakan.
            </p>
          </div>
          <Link
            href="/admin/monitor"
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Buka Live Monitor &rarr;
          </Link>
        </div>

        {recentSessions.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            Belum ada peserta yang memulai ujian.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">Peserta</th>
                  <th className="py-2.5 px-3 font-semibold">Jenjang</th>
                  <th className="py-2.5 px-3 font-semibold">Token</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold">Pelanggaran</th>
                  <th className="py-2.5 pl-3 text-right font-semibold">Skor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentSessions.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-4">
                      <p className="font-semibold text-slate-900">{row.studentName}</p>
                      <p className="text-xs text-slate-500">{row.originSchool}</p>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {row.level}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-700">
                      {row.tokenCode}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          row.status === "SUBMITTED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {row.status === "SUBMITTED" ? "Selesai" : "Berjalan"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-700">
                      {row.violationCount}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-semibold text-slate-900">
                      {row.totalScore !== null ? row.totalScore.toFixed(2) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
