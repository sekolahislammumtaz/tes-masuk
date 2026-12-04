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

  const buttonPrimaryStyle = {
    display: 'inline-block',
    borderRadius: 'var(--radius-xl)',
    backgroundColor: 'var(--color-primary-800)',
    padding: '0.5rem 1rem',
    fontSize: 'var(--text-sm)',
    fontWeight: 600,
    color: 'var(--color-neutral-50)',
    textDecoration: 'none',
    transition: 'background-color 0.2s',
    border: 'none',
    cursor: 'pointer'
  };

  const buttonSecondaryStyle = {
    display: 'inline-block',
    borderRadius: 'var(--radius-xl)',
    border: '1px solid var(--color-neutral-400)',
    backgroundColor: 'var(--color-neutral-50)',
    padding: '0.5rem 1rem',
    fontSize: 'var(--text-sm)',
    fontWeight: 600,
    color: 'var(--color-neutral-800)',
    textDecoration: 'none',
    transition: 'background-color 0.2s'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }} className="sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 700,
            color: 'var(--color-neutral-950)'
          }}>
            Ringkasan Panel Admin
          </h1>
          <p style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-neutral-700)',
            marginTop: 'var(--space-1)'
          }}>
            Pantau kesiapan bank soal SMP dan SMA, token aktif, dan progres peserta ujian.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Link
            href="/admin/questions"
            style={{
              display: 'inline-block',
              borderRadius: 'var(--radius-xl)',
              backgroundColor: 'var(--color-primary-800)',
              padding: '0.5rem 1rem',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: 'var(--color-neutral-50)',
              textDecoration: 'none',
              transition: 'background-color 0.2s',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Kelola dan Impor Soal
          </Link>
          <Link
            href="/admin/tokens"
            style={{
              display: 'inline-block',
              borderRadius: 'var(--radius-xl)',
              border: '1px solid var(--color-neutral-400)',
              backgroundColor: 'var(--color-neutral-50)',
              padding: '0.5rem 1rem',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: 'var(--color-neutral-800)',
              textDecoration: 'none',
              transition: 'background-color 0.2s'
            }}
          >
            Buat Token Ujian
          </Link>
        </div>
      </div>

      <section style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', 
        gap: 'var(--space-4)' 
      }}>
        <div style={{
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-neutral-300)',
          backgroundColor: 'var(--color-neutral-50)',
          padding: 'var(--space-5)',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <p style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--color-neutral-600)'
          }}>
            Bank Soal SMP (Aktif)
          </p>
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 'var(--text-3xl)', fontWeight: 700, color: 'var(--color-neutral-950)' }}>
              {smpTotal}
            </span>
            <span style={{
              borderRadius: '999px',
              padding: '0.25rem 0.625rem',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              backgroundColor: smpReadiness.ready ? 'var(--color-success-100)' : 'var(--color-warning-100)',
              color: smpReadiness.ready ? 'var(--color-success-700)' : 'var(--color-warning-800)'
            }}>
              {smpReadiness.ready ? "Siap (5×10)" : "Belum Lengkap"}
            </span>
          </div>
          <p style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-600)' }}>
            Minimal {DEFAULT_QUESTIONS_PER_SUBJECT} soal aktif per mapel.
          </p>
        </div>

        <div style={{
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-neutral-300)',
          backgroundColor: 'var(--color-neutral-50)',
          padding: 'var(--space-5)',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <p style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--color-neutral-600)'
          }}>
            Bank Soal SMA (Aktif)
          </p>
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 'var(--text-3xl)', fontWeight: 700, color: 'var(--color-neutral-950)' }}>
              {smaTotal}
            </span>
            <span style={{
              borderRadius: '999px',
              padding: '0.25rem 0.625rem',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              backgroundColor: smaReadiness.ready ? 'var(--color-success-100)' : 'var(--color-warning-100)',
              color: smaReadiness.ready ? 'var(--color-success-700)' : 'var(--color-warning-800)'
            }}>
              {smaReadiness.ready ? "Siap (5×10)" : "Belum Lengkap"}
            </span>
          </div>
          <p style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-600)' }}>
            Minimal {DEFAULT_QUESTIONS_PER_SUBJECT} soal aktif per mapel.
          </p>
        </div>

        <div style={{
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-neutral-300)',
          backgroundColor: 'var(--color-neutral-50)',
          padding: 'var(--space-5)',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <p style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--color-neutral-600)'
          }}>
            Token Ujian Aktif
          </p>
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 'var(--text-3xl)', fontWeight: 700, color: 'var(--color-neutral-950)' }}>
              {activeTokens.length}
            </span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-600)' }}>
              dari {tokens.length} token
            </span>
          </div>
          <p style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-600)' }}>
            <Link 
              href="/admin/tokens" 
              style={{ 
                color: 'var(--color-primary-800)', 
                fontWeight: 500, 
                textDecoration: 'none' 
              }}
            >
              Kelola token sesi
            </Link>
          </p>
        </div>

        <div style={{
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-neutral-300)',
          backgroundColor: 'var(--color-neutral-50)',
          padding: 'var(--space-5)',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <p style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--color-neutral-600)'
          }}>
            Peserta Selesai
          </p>
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 'var(--text-3xl)', fontWeight: 700, color: 'var(--color-neutral-950)' }}>
              {submittedCount}
            </span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-700)' }}>
              {inProgressCount} berjalan{lockedCount > 0 ? ` (${lockedCount} terkunci)` : ""}
            </span>
          </div>
          <p style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-600)' }}>
            <Link 
              href="/admin/results" 
              style={{ 
                color: 'var(--color-primary-800)', 
                fontWeight: 500, 
                textDecoration: 'none' 
              }}
            >
              Lihat hasil dan ekspor CSV
            </Link>
          </p>
        </div>
      </section>

      <section style={{ 
        display: 'grid', 
        gridTemplateColumns: '1fr',
        gap: 'var(--space-6)' 
      }} className="lg:grid-cols-2">
        {levelSummaries.map(({ level, readiness }) => (
          <div
            key={level}
            style={{
              borderRadius: 'var(--radius-xl)',
              border: '1px solid var(--color-neutral-300)',
              backgroundColor: 'var(--color-neutral-50)',
              padding: 'var(--space-5)',
              boxShadow: 'var(--shadow-sm)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-4)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h2 style={{
                  fontSize: 'var(--text-base)',
                  fontWeight: 700,
                  color: 'var(--color-neutral-950)'
                }}>
                  Kesiapan Bank Soal {level}
                </h2>
                <p style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--color-neutral-600)'
                }}>
                  Target default {DEFAULT_QUESTIONS_PER_SUBJECT} soal per mata pelajaran
                </p>
              </div>
              <Link
                href={`/admin/questions?level=${level}`}
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--color-primary-800)',
                  textDecoration: 'none'
                }}
              >
                Buka Bank Soal
              </Link>
            </div>

            <div style={{ 
              display: 'grid', 
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.625rem' 
            }}>
              {SUBJECTS.map((subject) => {
                const count = readiness.counts[subject];
                const ok = count >= DEFAULT_QUESTIONS_PER_SUBJECT;
                return (
                  <div
                    key={subject}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      borderRadius: 'var(--radius-xl)',
                      border: `1px solid ${ok ? 'rgba(21, 128, 61, 0.2)' : 'var(--color-warning-300)'}`,
                      backgroundColor: ok ? 'rgba(220, 252, 231, 0.7)' : 'var(--color-warning-50)',
                      padding: '0.625rem 0.875rem',
                      fontSize: 'var(--text-sm)',
                      color: ok ? 'var(--color-success-700)' : 'var(--color-warning-900)'
                    }}
                  >
                    <span style={{ 
                      fontWeight: 500, 
                      overflow: 'hidden', 
                      textOverflow: 'ellipsis', 
                      whiteSpace: 'nowrap',
                      marginRight: 'var(--space-2)'
                    }}>
                      {SUBJECT_LABELS[subject]}
                    </span>
                    <span style={{
                      flexShrink: 0,
                      borderRadius: '999px',
                      padding: '0.125rem 0.5rem',
                      fontSize: 'var(--text-xs)',
                      fontWeight: 700,
                      backgroundColor: ok ? 'rgba(21, 128, 61, 0.2)' : 'rgba(251, 191, 36, 0.3)',
                      color: ok ? 'var(--color-success-700)' : 'var(--color-warning-900)'
                    }}>
                      {count}/{DEFAULT_QUESTIONS_PER_SUBJECT}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section style={{
        borderRadius: 'var(--radius-xl)',
        border: '1px solid var(--color-neutral-300)',
        backgroundColor: 'var(--color-neutral-50)',
        padding: 'var(--space-5)',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-4)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{
              fontSize: 'var(--text-base)',
              fontWeight: 700,
              color: 'var(--color-neutral-950)'
            }}>
              Aktivitas Peserta Terbaru
            </h2>
            <p style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-neutral-600)'
            }}>
              6 sesi ujian terakhir yang masuk atau selesai dikerjakan.
            </p>
          </div>
          <Link
            href="/admin/monitor"
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              color: 'var(--color-primary-800)',
              textDecoration: 'none'
            }}
          >
            Buka Live Monitor
          </Link>
        </div>

        {recentSessions.length === 0 ? (
          <p style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-neutral-600)',
            padding: 'var(--space-4) 0',
            textAlign: 'center'
          }}>
            Belum ada peserta yang memulai ujian.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', textAlign: 'left', fontSize: 'var(--text-sm)' }}>
              <thead>
                <tr style={{ 
                  borderBottom: '1px solid var(--color-neutral-300)', 
                  fontSize: 'var(--text-xs)', 
                  color: 'var(--color-neutral-600)' 
                }}>
                  <th style={{ padding: '0.625rem 1rem 0.625rem 0', fontWeight: 600 }}>Peserta</th>
                  <th style={{ padding: '0.625rem 0.75rem', fontWeight: 600 }}>Jenjang</th>
                  <th style={{ padding: '0.625rem 0.75rem', fontWeight: 600 }}>Token</th>
                  <th style={{ padding: '0.625rem 0.75rem', fontWeight: 600 }}>Status</th>
                  <th style={{ padding: '0.625rem 0.75rem', fontWeight: 600 }}>Pelanggaran</th>
                  <th style={{ padding: '0.625rem 0 0.625rem 0.75rem', fontWeight: 600, textAlign: 'right' }}>Skor</th>
                </tr>
              </thead>
              <tbody>
                {recentSessions.map((row) => (
                  <tr 
                    key={row.id} 
                    style={{ borderBottom: '1px solid var(--color-neutral-200)' }}
                  >
                    <td style={{ padding: '0.625rem 1rem 0.625rem 0' }}>
                      <p style={{ fontWeight: 600, color: 'var(--color-neutral-950)' }}>{row.studentName}</p>
                      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-600)' }}>{row.originSchool}</p>
                    </td>
                    <td style={{ padding: '0.625rem 0.75rem' }}>
                      <span style={{
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-neutral-200)',
                        padding: '0.125rem 0.5rem',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 600,
                        color: 'var(--color-neutral-800)'
                      }}>
                        {row.level}
                      </span>
                    </td>
                    <td style={{ 
                      padding: '0.625rem 0.75rem', 
                      fontFamily: 'monospace', 
                      fontSize: 'var(--text-xs)', 
                      color: 'var(--color-neutral-800)' 
                    }}>
                      {row.tokenCode}
                    </td>
                    <td style={{ padding: '0.625rem 0.75rem' }}>
                      <span style={{
                        display: 'inline-flex',
                        borderRadius: '999px',
                        padding: '0.125rem 0.625rem',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 600,
                        backgroundColor: row.status === "SUBMITTED" ? 'var(--color-success-100)' : 'var(--color-warning-100)',
                        color: row.status === "SUBMITTED" ? 'var(--color-success-700)' : 'var(--color-warning-800)'
                      }}>
                        {row.status === "SUBMITTED" ? "Selesai" : "Berjalan"}
                      </span>
                    </td>
                    <td style={{ 
                      padding: '0.625rem 0.75rem', 
                      fontSize: 'var(--text-xs)', 
                      color: 'var(--color-neutral-800)' 
                    }}>
                      {row.violationCount}
                    </td>
                    <td style={{ 
                      padding: '0.625rem 0 0.625rem 0.75rem', 
                      textAlign: 'right', 
                      fontWeight: 600, 
                      color: 'var(--color-neutral-950)' 
                    }}>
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
