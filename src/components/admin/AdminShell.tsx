"use client";

import Link from "next/link";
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
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-emerald-800/80 bg-emerald-950 text-white shadow-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex h-16 items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Link
                href="/admin"
                className="flex items-center gap-3 min-w-0 group"
              >
                <div className="h-9 w-9 shrink-0 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300 font-bold text-base">
                  M
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-300 truncate">
                    Panel Panitia PPDB
                  </p>
                  <p className="text-sm sm:text-base font-bold text-white truncate">
                    CBT SMP &amp; SMA Islam Mumtaz
                  </p>
                </div>
              </Link>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-700 bg-emerald-900/80 px-3 py-1 text-xs font-medium text-emerald-100">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                {username}
              </span>
              <Link
                href="/"
                className="hidden md:inline-flex items-center rounded-lg border border-emerald-700/80 px-2.5 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-900 transition-colors"
              >
                Halaman Peserta
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="inline-flex items-center rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-emerald-950 hover:bg-amber-400 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {isLoggingOut ? "Keluar..." : "Keluar"}
              </button>
            </div>
          </div>

          <nav
            aria-label="Navigasi Admin"
            className="flex items-center gap-1 overflow-x-auto pb-2.5 pt-1 -mx-1 px-1"
          >
            {NAV_ITEMS.map((item) => {
              const active = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors ${
                    active
                      ? "bg-white text-emerald-950 shadow-sm font-semibold"
                      : "text-emerald-100/85 hover:bg-emerald-900 hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
