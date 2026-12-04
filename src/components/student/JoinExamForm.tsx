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
              "Sesi ujian Anda masih aktif di perangkat lain. Masukkan Kode Lanjut 4 digit untuk melanjutkan."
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

  const inputBaseStyle = {
    width: '100%',
    borderRadius: 'var(--radius-xl)',
    border: '1px solid var(--color-neutral-400)',
    backgroundColor: 'var(--color-neutral-50)',
    padding: '0.625rem 1rem',
    fontSize: 'var(--text-sm)',
    color: 'var(--color-neutral-950)',
    transition: 'border-color 0.2s, box-shadow 0.2s',
  };

  const labelStyle = {
    display: 'block',
    fontSize: 'var(--text-sm)',
    fontWeight: 600,
    color: 'var(--color-neutral-900)',
    marginBottom: '0.375rem'
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }} noValidate>
      <div>
        <span style={labelStyle}>
          Pilih jenjang tes masuk
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-3)' }} role="radiogroup" aria-label="Jenjang Tes Masuk">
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
                style={{
                  textAlign: 'left',
                  borderRadius: 'var(--radius-xl)',
                  border: active ? '1px solid var(--color-primary-700)' : '1px solid var(--color-neutral-300)',
                  backgroundColor: active ? 'rgba(61, 96, 149, 0.05)' : 'var(--color-neutral-50)',
                  padding: 'var(--space-4)',
                  transition: 'all 0.2s',
                  cursor: 'pointer',
                  opacity: (needsResumeCode || isSubmitting) ? 0.6 : 1,
                  boxShadow: active ? '0 0 0 3px rgba(61, 96, 149, 0.1)' : 'none'
                }}
                onMouseEnter={(e) => !active && !needsResumeCode && !isSubmitting && (e.currentTarget.style.borderColor = 'var(--color-primary-600)')}
                onMouseLeave={(e) => !active && (e.currentTarget.style.borderColor = 'var(--color-neutral-300)')}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-primary-800)',
                    padding: '0.125rem 0.625rem',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 700,
                    color: 'var(--color-neutral-50)'
                  }}>
                    {opt.value}
                  </span>
                  <span style={{
                    height: '16px',
                    width: '16px',
                    borderRadius: '50%',
                    border: active ? '1px solid var(--color-primary-800)' : '1px solid var(--color-neutral-400)',
                    backgroundColor: active ? 'var(--color-primary-800)' : 'var(--color-neutral-50)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    {active && <span style={{ height: '6px', width: '6px', borderRadius: '50%', backgroundColor: 'var(--color-neutral-50)' }} />}
                  </span>
                </div>
                <p style={{ marginTop: 'var(--space-2)', fontWeight: 600, color: 'var(--color-neutral-950)' }}>{opt.title}</p>
                <p style={{ marginTop: '0.125rem', fontSize: 'var(--text-xs)', color: 'var(--color-neutral-700)' }}>{opt.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div>
          <label htmlFor="studentName" style={labelStyle}>
            Nama lengkap peserta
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
            style={{
              ...inputBaseStyle,
              opacity: (needsResumeCode || isSubmitting) ? 0.6 : 1
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-primary-700)';
              e.currentTarget.style.boxShadow = '0 0 0 3px rgba(61, 96, 149, 0.1)';
              e.currentTarget.style.outline = 'none';
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-neutral-400)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          />
        </div>

        <div>
          <label htmlFor="originSchool" style={labelStyle}>
            Asal sekolah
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
            style={{
              ...inputBaseStyle,
              opacity: (needsResumeCode || isSubmitting) ? 0.6 : 1
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-primary-700)';
              e.currentTarget.style.boxShadow = '0 0 0 3px rgba(61, 96, 149, 0.1)';
              e.currentTarget.style.outline = 'none';
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-neutral-400)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          />
        </div>

        <div>
          <label htmlFor="tokenCode" style={labelStyle}>
            Token ujian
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
            style={{
              ...inputBaseStyle,
              fontFamily: 'monospace',
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              opacity: (needsResumeCode || isSubmitting) ? 0.6 : 1
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-primary-700)';
              e.currentTarget.style.boxShadow = '0 0 0 3px rgba(61, 96, 149, 0.1)';
              e.currentTarget.style.outline = 'none';
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-neutral-400)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          />
        </div>

        {needsResumeCode && (
          <div style={{
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--color-warning-300)',
            backgroundColor: 'var(--color-warning-50)',
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-3)'
          }}>
            <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
              <div>
                <p style={{
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  color: 'var(--color-warning-900)'
                }}>
                  Verifikasi Kode Lanjut (4 digit)
                </p>
                <p style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--color-warning-800)',
                  marginTop: '0.125rem'
                }}>
                  Masukkan kode 4 digit yang tampil di layar ujian sebelumnya, atau minta pengawas membuka kunci perangkat Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetResumeStep}
                disabled={isSubmitting}
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 500,
                  color: 'var(--color-warning-900)',
                  textDecoration: 'underline',
                  flexShrink: 0,
                  cursor: 'pointer',
                  background: 'none',
                  border: 'none',
                  padding: 0
                }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--color-warning-800)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--color-warning-900)'}
              >
                Ubah Data
              </button>
            </div>
            <div>
              <label htmlFor="resumeCode" style={{ position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0 }}>
                Kode Lanjut 4 digit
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
                style={{
                  width: '100%',
                  borderRadius: 'var(--radius-xl)',
                  border: '1px solid var(--color-warning-400)',
                  backgroundColor: 'var(--color-neutral-50)',
                  padding: '0.625rem 1rem',
                  textAlign: 'center',
                  fontSize: 'var(--text-lg)',
                  fontFamily: 'monospace',
                  fontWeight: 700,
                  letterSpacing: '0.5em',
                  color: 'var(--color-neutral-950)',
                  transition: 'border-color 0.2s, box-shadow 0.2s'
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = 'var(--color-primary-700)';
                  e.currentTarget.style.boxShadow = '0 0 0 3px rgba(61, 96, 149, 0.1)';
                  e.currentTarget.style.outline = 'none';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = 'var(--color-warning-400)';
                  e.currentTarget.style.boxShadow = 'none';
                }}
              />
            </div>
          </div>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--color-error-200)',
            backgroundColor: 'var(--color-error-50)',
            padding: '0.75rem 1rem',
            fontSize: 'var(--text-sm)',
            color: 'var(--color-error-800)'
          }}
        >
          {errorMessage}
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        style={{
          width: '100%',
          borderRadius: 'var(--radius-xl)',
          backgroundColor: 'var(--color-primary-800)',
          padding: '0.75rem 1.25rem',
          fontSize: 'var(--text-sm)',
          fontWeight: 600,
          color: 'var(--color-neutral-50)',
          boxShadow: 'var(--shadow-sm)',
          border: 'none',
          cursor: 'pointer',
          opacity: isSubmitting ? 0.6 : 1,
          transition: 'background-color 0.2s, transform 0.1s, opacity 0.2s',
          outline: 'none'
        }}
        onMouseEnter={(e) => !isSubmitting && (e.currentTarget.style.backgroundColor = 'var(--color-primary-700)')}
        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-primary-800)')}
        onMouseDown={(e) => !isSubmitting && (e.currentTarget.style.transform = 'translateY(1px)')}
        onMouseUp={(e) => (e.currentTarget.style.transform = 'translateY(0)')}
        onFocus={(e) => {
          e.currentTarget.style.boxShadow = '0 0 0 3px rgba(61, 96, 149, 0.3)';
        }}
        onBlur={(e) => {
          e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
        }}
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
