import Link from "next/link";
import Image from "next/image";
import JoinExamForm from "@/components/student/JoinExamForm";
import { ensureExamReady } from "@/lib/student-session";

export const dynamic = "force-dynamic";

export default function HomePage() {
  ensureExamReady();

  return (
    <div className="min-h-screen flex flex-col" style={{
      background: 'linear-gradient(to bottom, var(--color-primary-950), var(--color-primary-800), var(--color-neutral-200))'
    }}>
      <header style={{
        borderBottom: '1px solid rgba(212, 175, 55, 0.3)',
        backgroundColor: 'rgba(10, 22, 40, 0.6)',
        backdropFilter: 'blur(8px)'
      }}>
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div style={{
              height: '48px',
              width: '48px',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid rgba(212, 175, 55, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              backgroundColor: 'var(--color-neutral-50)'
            }}>
              <Image 
                src="/mumtaz.png" 
                alt="Logo SMP SMA Islam Mumtaz" 
                width={40} 
                height={40}
                style={{ objectFit: 'contain' }}
              />
            </div>
            <div>
              <p style={{
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                color: 'var(--color-accent-400)',
                marginBottom: '2px'
              }}>
                Penerimaan Peserta Didik Baru
              </p>
              <h1 style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 700,
                color: 'var(--color-neutral-50)',
                lineHeight: 1.2
              }}>
                SMP &amp; SMA Islam Mumtaz
              </h1>
            </div>
          </div>
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            borderRadius: '999px',
            border: '1px solid var(--color-primary-700)',
            backgroundColor: 'rgba(29, 78, 127, 0.8)',
            padding: '0.25rem 0.75rem',
            fontSize: 'var(--text-xs)',
            fontWeight: 500,
            color: 'var(--color-neutral-100)'
          }} className="hidden sm:inline-flex">
            Computer-Based Test
          </span>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-5 space-y-5" style={{ color: 'var(--color-neutral-50)' }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            borderRadius: '999px',
            backgroundColor: 'rgba(255, 255, 255, 0.1)',
            padding: '0.25rem 0.75rem',
            fontSize: 'var(--text-xs)',
            fontWeight: 500,
            color: 'var(--color-accent-300)',
            border: '1px solid rgba(255, 255, 255, 0.15)'
          }}>
            <span>Bismillahirrahmanirrahim</span>
          </div>
          <h2 style={{
            fontSize: 'var(--text-3xl)',
            fontWeight: 700,
            lineHeight: 1.2,
            letterSpacing: '-0.01em'
          }}>
            Tes Masuk SMP dan SMA Islam Mumtaz
          </h2>
          <p style={{
            fontSize: 'var(--text-base)',
            color: 'rgba(241, 245, 249, 0.9)',
            lineHeight: 1.6
          }}>
            Pilih jenjang (SMP atau SMA), isi nama dan asal sekolah sesuai formulir pendaftaran, lalu masukkan token ujian dari panitia.
          </p>

          <div style={{
            borderRadius: 'var(--radius-xl)',
            border: '1px solid rgba(61, 96, 149, 0.7)',
            backgroundColor: 'rgba(10, 22, 40, 0.5)',
            padding: 'var(--space-5)'
          }}>
            <h3 style={{
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: 'var(--color-accent-400)',
              marginBottom: 'var(--space-3)'
            }}>
              Ketentuan ujian
            </h3>
            <ul style={{
              listStyle: 'disc',
              paddingLeft: 'var(--space-5)',
              fontSize: 'var(--text-sm)',
              color: 'rgba(241, 245, 249, 0.9)',
              lineHeight: 1.6
            }}>
              <li style={{ marginBottom: 'var(--space-2)' }}>
                Materi tes mencakup 5 bidang studi: Matematika, Bahasa Indonesia, Bahasa Inggris, IPAS, dan Agama Islam.
              </li>
              <li style={{ marginBottom: 'var(--space-2)' }}>
                Ujian berjalan dalam layar penuh. Jangan pindah tab atau keluar dari layar ujian.
              </li>
              <li style={{ marginBottom: 'var(--space-2)' }}>
                Catat Kode Lanjut 4 digit yang muncul di layar untuk berjaga-jaga bila koneksi terputus.
              </li>
              <li>Hasil tes diumumkan resmi oleh Panitia PPDB.</li>
            </ul>
          </div>
        </section>

        <section className="lg:col-span-7">
          <div style={{
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--color-neutral-300)',
            backgroundColor: 'var(--color-neutral-50)',
            padding: 'var(--space-6) var(--space-8)',
            boxShadow: 'var(--shadow-xl)'
          }}>
            <div style={{
              marginBottom: 'var(--space-6)',
              paddingBottom: 'var(--space-4)',
              borderBottom: '1px solid var(--color-neutral-200)'
            }}>
              <h3 style={{
                fontSize: 'var(--text-xl)',
                fontWeight: 700,
                color: 'var(--color-neutral-950)'
              }}>
                Masuk ruang ujian
              </h3>
              <p style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--color-neutral-700)',
                marginTop: 'var(--space-1)'
              }}>
                Pastikan nama dan asal sekolah ditulis dengan benar sebelum memulai.
              </p>
            </div>
            <JoinExamForm />
          </div>
        </section>
      </main>

      <footer style={{
        borderTop: '1px solid var(--color-neutral-300)',
        backgroundColor: 'rgba(255, 255, 255, 0.9)',
        padding: 'var(--space-4) var(--space-4)'
      }}>
        <div className="mx-auto max-w-5xl flex flex-col sm:flex-row items-center justify-between gap-2" style={{
          fontSize: 'var(--text-xs)',
          color: 'var(--color-neutral-600)'
        }}>
          <p>&copy; {new Date().getFullYear()} CBT Seleksi Masuk SMP &amp; SMA Islam Mumtaz</p>
          <Link
            href="/admin/login"
            style={{
              color: 'var(--color-neutral-600)',
              textDecoration: 'underline',
              textUnderlineOffset: '4px',
              transition: 'color 0.2s'
            }}
          >
            Login Admin / Pengawas
          </Link>
        </div>
      </footer>
    </div>
  );
}
