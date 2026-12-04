import Link from "next/link";
import { ensureExamReady } from "@/lib/student-session";

export const dynamic = "force-dynamic";

export default function ExamCompletedPage() {
  ensureExamReady();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12" style={{
      background: 'linear-gradient(to bottom, var(--color-primary-950), var(--color-primary-800), var(--color-neutral-200))'
    }}>
      <main style={{
        width: '100%',
        maxWidth: '32rem',
        borderRadius: 'var(--radius-xl)',
        border: '1px solid var(--color-neutral-300)',
        backgroundColor: 'var(--color-neutral-50)',
        padding: 'var(--space-8)',
        boxShadow: 'var(--shadow-xl)',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-6)'
      }}>
        <div style={{
          margin: '0 auto',
          height: '64px',
          width: '64px',
          borderRadius: '50%',
          backgroundColor: 'var(--color-success-100)',
          color: 'var(--color-success-700)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}>
          <svg
            aria-hidden="true"
            style={{ height: '36px', width: '36px' }}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <p style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--color-success-700)'
          }}>
            Alhamdulillah
          </p>
          <h1 style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 700,
            color: 'var(--color-neutral-950)'
          }}>
            Ujian Selesai
          </h1>
          <p style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-neutral-700)',
            lineHeight: 1.6
          }}>
            Terima kasih telah mengikuti Tes Masuk SMP dan SMA Islam Mumtaz. Seluruh jawaban Anda tersimpan di sistem.
          </p>
        </div>

        <div style={{
          borderRadius: 'var(--radius-lg)',
          border: '1px solid rgba(21, 128, 61, 0.2)',
          backgroundColor: 'rgba(220, 252, 231, 0.7)',
          padding: 'var(--space-4)',
          fontSize: 'var(--text-sm)',
          color: 'var(--color-success-700)',
          lineHeight: 1.6
        }}>
          Hasil penilaian ujian dikelola oleh Panitia PPDB dan akan diinformasikan secara resmi oleh pihak sekolah. Silakan tinggalkan ruang ujian dengan tertib.
        </div>

        <div style={{ paddingTop: 'var(--space-2)' }}>
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 'var(--radius-xl)',
              backgroundColor: 'var(--color-primary-800)',
              padding: '0.625rem 1.25rem',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: 'var(--color-neutral-50)',
              textDecoration: 'none',
              transition: 'background-color 0.2s, transform 0.1s',
              outline: 'none'
            }}
          >
            Kembali ke Beranda
          </Link>
        </div>
      </main>
    </div>
  );
}
