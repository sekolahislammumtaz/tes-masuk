"use client";

import { useEffect, useRef, useState } from "react";
import { formatCountdownMmSs } from "@/lib/anticheat";

interface LockOverlayProps {
  lockedUntil: number;
  clockOffsetMs: number;
  violationCount: number;
  violationsPerLock: number;
  isFullscreen: boolean;
  onUnlocked: () => void;
}

function computeRemainingSeconds(lockedUntil: number, clockOffsetMs: number): number {
  const serverNow = Date.now() + clockOffsetMs;
  return Math.max(0, Math.ceil((lockedUntil - serverNow) / 1000));
}

/**
 * Full-screen server-backed lockout overlay displayed when a student reaches N violations.
 * Automatically notifies onUnlocked once the server-synced countdown hits 00:00.
 */
export default function LockOverlay({
  lockedUntil,
  clockOffsetMs,
  violationCount,
  violationsPerLock,
  isFullscreen,
  onUnlocked,
}: LockOverlayProps) {
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    computeRemainingSeconds(lockedUntil, clockOffsetMs)
  );
  const autoUnlockedRef = useRef(false);
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;
  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;

  useEffect(() => {
    autoUnlockedRef.current = false;
    const initial = computeRemainingSeconds(lockedUntil, clockOffsetMs);
    setRemainingSeconds(initial);

    if (initial <= 0 && isFullscreenRef.current && !autoUnlockedRef.current) {
      autoUnlockedRef.current = true;
      onUnlockedRef.current();
      return;
    }

    const timer = window.setInterval(() => {
      const next = computeRemainingSeconds(lockedUntil, clockOffsetMs);
      setRemainingSeconds(next);
      if (next <= 0) {
        window.clearInterval(timer);
        // Auto-unlock immediately when already in fullscreen; otherwise keep the
        // manual button visible so the click provides a browser user gesture for fullscreen.
        if (isFullscreenRef.current && !autoUnlockedRef.current) {
          autoUnlockedRef.current = true;
          onUnlockedRef.current();
        }
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [lockedUntil, clockOffsetMs]);

  const handleManualContinue = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // ExamRunner handles the fullscreen prompt if the browser rejects fullscreen.
    }
    onUnlockedRef.current();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-overlay-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/95 px-4 py-8 backdrop-blur-sm select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-7 text-center text-white shadow-2xl space-y-6">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40">
          <svg
            aria-hidden="true"
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
            />
          </svg>
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center rounded-full bg-rose-500/20 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-rose-300">
            Pelanggaran ke-{violationCount} (Batas {violationsPerLock}x)
          </span>
          <h2 id="lock-overlay-title" className="text-xl font-bold text-white">
            Layar Ujian Terkunci Sementara
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Layar dikunci selama 1 menit karena sudah melakukan 3x pelanggaran.
          </p>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-950/80 py-5 px-4">
          <p className="text-xs uppercase tracking-widest text-slate-400 mb-1">
            Sisa Waktu Kunci
          </p>
          <p
            aria-live="polite"
            className="font-mono text-4xl font-bold tracking-wider text-amber-300"
          >
            {formatCountdownMmSs(remainingSeconds)}
          </p>
        </div>

        {remainingSeconds <= 0 ? (
          <button
            type="button"
            onClick={handleManualContinue}
            className="w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            Lanjutkan Ujian (Masuk Layar Penuh)
          </button>
        ) : (
          <p className="text-xs text-slate-400">
            Layar akan terbuka otomatis setelah hitung mundur mencapai{" "}
            <span className="font-mono font-semibold text-slate-200">00:00</span>. Tidak perlu
            memanggil pengawas.
          </p>
        )}
      </div>
    </div>
  );
}
