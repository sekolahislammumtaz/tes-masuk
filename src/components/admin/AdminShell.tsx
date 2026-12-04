"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

interface AdminShellProps {
  username: string;
  children: ReactNode;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Ringkasan", exact: true },
  { href: "/admin/questions", label: "Bank Soal", exact: false },
  { href: "/admin/tokens", label: "Token Ujian", exact: false },
  { href: "/admin/monitor", label: "Monitor Sesi", exact: false },
  { href: "/admin/results", label: "Hasil & Nilai", exact: false },
  { href: "/admin/settings", label: "Pengaturan", exact: false },
];

export default function AdminShell({ username, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      router.push("/admin/login");
      router.refresh();
    }
  }

  return (
    <div style={{ 
      minHeight: '100vh', 
      display: 'flex', 
      flexDirection: 'column', 
      backgroundColor: 'var(--color-neutral-200)', 
      color: 'var(--color-neutral-950)' 
    }}>
      <header style={{
        position: 'sticky',
        top: 0,
        zIndex: 30,
        borderBottom: '1px solid rgba(30, 58, 95, 0.8)',
        backgroundColor: 'var(--color-primary-950)',
        color: 'var(--color-neutral-50)',
        boxShadow: 'var(--shadow-sm)'
      }}>
        <div style={{ 
          maxWidth: '80rem', 
          margin: '0 auto', 
          padding: '0 var(--space-4)' 
        }}>
          <div style={{ 
            display: 'flex', 
            height: '64px', 
            alignItems: 'center', 
            justifyContent: 'space-between', 
            gap: 'var(--space-4)' 
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
              <Link
                href="/admin"
                style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0, textDecoration: 'none' }}
              >
                <div style={{
                  height: '36px',
                  width: '36px',
                  flexShrink: 0,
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
                    width={30} 
                    height={30}
                    style={{ objectFit: 'contain' }}
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <p style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    color: 'var(--color-accent-400)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                  }}>
                    Panel Panitia PPDB
                  </p>
                  <p style={{
                    fontSize: 'var(--text-base)',
                    fontWeight: 700,
                    color: 'var(--color-neutral-50)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                  }}>
                    CBT SMP dan SMA Islam Mumtaz
                  </p>
                </div>
              </Link>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                borderRadius: '999px',
                border: '1px solid var(--color-primary-700)',
                backgroundColor: 'rgba(29, 78, 127, 0.8)',
                padding: '0.25rem 0.75rem',
                fontSize: 'var(--text-xs)',
                fontWeight: 500,
                color: 'var(--color-neutral-100)'
              }} className="hidden sm:inline-flex">
                <span style={{
                  height: '8px',
                  width: '8px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-accent-400)'
                }} />
                {username}
              </span>
              <Link
                href="/"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid rgba(61, 96, 149, 0.8)',
                  padding: '0.375rem 0.625rem',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 500,
                  color: 'var(--color-neutral-100)',
                  textDecoration: 'none',
                  transition: 'background-color 0.2s'
                }}
                className="hidden md:inline-flex"
              >
                Halaman Peserta
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: 'var(--radius-lg)',
                  backgroundColor: 'var(--color-accent-500)',
                  padding: '0.375rem 0.75rem',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--color-primary-950)',
                  border: 'none',
                  cursor: 'pointer',
                  opacity: isLoggingOut ? 0.6 : 1,
                  transition: 'background-color 0.2s, opacity 0.2s'
                }}
              >
                {isLoggingOut ? "Keluar..." : "Keluar"}
              </button>
            </div>
          </div>

          <nav
            aria-label="Navigasi Admin"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.25rem',
              overflowX: 'auto',
              paddingBottom: '0.625rem',
              paddingTop: '0.25rem',
              margin: '0 -0.25rem',
              padding: '0.25rem'
            }}
          >
            {NAV_ITEMS.map((item) => {
              const active = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  style={{
                    flexShrink: 0,
                    borderRadius: 'var(--radius-lg)',
                    padding: '0.375rem 0.75rem',
                    fontSize: 'var(--text-sm)',
                    fontWeight: active ? 600 : 500,
                    transition: 'background-color 0.2s, color 0.2s',
                    textDecoration: 'none',
                    backgroundColor: active ? 'var(--color-neutral-50)' : 'transparent',
                    color: active ? 'var(--color-primary-950)' : 'rgba(241, 245, 249, 0.85)',
                    boxShadow: active ? 'var(--shadow-sm)' : 'none'
                  }}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main style={{
        flex: 1,
        maxWidth: '80rem',
        width: '100%',
        margin: '0 auto',
        padding: 'var(--space-6) var(--space-4)'
      }}>
        {children}
      </main>
    </div>
  );
}
