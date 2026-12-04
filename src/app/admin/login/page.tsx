"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

interface LoginResponse {
  ok: boolean;
  message?: string;
  admin?: { id: number; username: string };
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = (await response.json()) as LoginResponse;
      if (!response.ok || !data.ok) {
        setErrorMessage(data.message ?? "Username atau password tidak valid.");
        return;
      }

      router.push("/admin");
      router.refresh();
    } catch {
      setErrorMessage("Gagal terhubung ke server. Silakan coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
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
    <div className="min-h-screen flex flex-col justify-center items-center px-4 py-12" style={{
      background: 'linear-gradient(to bottom, var(--color-primary-950), var(--color-primary-800), var(--color-neutral-200))'
    }}>
      <div style={{ width: '100%', maxWidth: '28rem', display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
        <div style={{ textAlign: 'center', color: 'var(--color-neutral-50)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', alignItems: 'center' }}>
          <div style={{
            height: '56px',
            width: '56px',
            borderRadius: 'var(--radius-xl)',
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
              width={48} 
              height={48}
              style={{ objectFit: 'contain' }}
            />
          </div>
          <p style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--color-accent-400)'
          }}>
            Portal Administrasi dan Pengawas
          </p>
          <h1 style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 700
          }}>
            CBT SMP dan SMA Islam Mumtaz
          </h1>
        </div>

        <div style={{
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-neutral-300)',
          backgroundColor: 'var(--color-neutral-50)',
          padding: 'var(--space-6) var(--space-8)',
          boxShadow: 'var(--shadow-xl)'
        }}>
          <div style={{
            marginBottom: 'var(--space-5)',
            paddingBottom: 'var(--space-4)',
            borderBottom: '1px solid var(--color-neutral-200)'
          }}>
            <h2 style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 700,
              color: 'var(--color-neutral-950)'
            }}>
              Masuk dashboard admin
            </h2>
            <p style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--color-neutral-700)',
              marginTop: 'var(--space-1)'
            }}>
              Gunakan akun admin panitia untuk mengelola bank soal, token, monitor, dan nilai.
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div>
              <label htmlFor="admin-username" style={labelStyle}>
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                style={inputBaseStyle}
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
              <label htmlFor="admin-password" style={labelStyle}>
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password admin"
                style={inputBaseStyle}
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

            {errorMessage && (
              <div
                role="alert"
                style={{
                  borderRadius: 'var(--radius-xl)',
                  border: '1px solid var(--color-error-200)',
                  backgroundColor: 'var(--color-error-50)',
                  padding: '0.625rem 1rem',
                  fontSize: 'var(--text-sm)',
                  color: 'var(--color-error-800)',
                  fontWeight: 500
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
                padding: '0.625rem 1rem',
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                color: 'var(--color-neutral-50)',
                border: 'none',
                cursor: 'pointer',
                opacity: isSubmitting ? 0.6 : 1,
                transition: 'background-color 0.2s, opacity 0.2s, transform 0.1s',
                outline: 'none'
              }}
            >
              {isSubmitting ? "Memeriksa..." : "Masuk ke Panel Admin"}
            </button>
          </form>

          <div style={{
            marginTop: 'var(--space-5)',
            paddingTop: 'var(--space-4)',
            borderTop: '1px solid var(--color-neutral-200)',
            textAlign: 'center'
          }}>
            <Link
              href="/"
              style={{
                fontSize: 'var(--text-xs)',
                fontWeight: 500,
                color: 'var(--color-neutral-600)',
                textDecoration: 'underline',
                textUnderlineOffset: '4px',
                transition: 'color 0.2s'
              }}
            >
              ← Kembali ke Halaman Masuk Peserta
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
