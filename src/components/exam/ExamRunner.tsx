"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  SUBJECTS,
  SUBJECT_LABELS,
  type ExamLevel,
  type OptionKey,
  type SubjectCode,
  type ViolationType,
} from "@/lib/constants";
import { formatCountdownMmSs } from "@/lib/anticheat";
import AntiCheatGuard from "@/components/exam/AntiCheatGuard";
import LockOverlay from "@/components/exam/LockOverlay";

interface ExamQuestion {
  orderIndex: number;
  subject: SubjectCode;
  subjectLabel: string;
  questionText: string;
  options: Array<{ key: OptionKey; text: string }>;
  selectedOption: OptionKey | null;
}

interface ExamStatePayload {
  sessionId: number;
  level: ExamLevel;
  studentName: string;
  originSchool: string;
  resumeCode: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  serverNow: number;
  startedAt: number;
  expiresAt: number;
  violationCount: number;
  violationsPerLock: number;
  lockDurationSeconds: number;
  lockedUntil: number | null;
  questions: ExamQuestion[];
}

type SyncStatus = "idle" | "saving" | "saved" | "offline";

interface PendingAnswer {
  orderIndex: number;
  selectedOption: OptionKey;
}

/**
 * Interactive 50-question Chromebook CBT runner with fullscreen entry gate,
 * server-synced countdowns, anti-cheat integration, and offline-tolerant answer queue.
 */
export default function ExamRunner() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [examState, setExamState] = useState<ExamStatePayload | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const [hasEnteredGate, setHasEnteredGate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [remainingExamSeconds, setRemainingExamSeconds] = useState<number>(0);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [pendingCount, setPendingCount] = useState(0);

  const [warningNotice, setWarningNotice] = useState<string | null>(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const pendingQueueRef = useRef<Map<number, PendingAnswer>>(new Map());
  const flushPromiseRef = useRef<Promise<boolean> | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryDelayRef = useRef(2000);
  const autoSubmittedRef = useRef(false);
  const warningTimerRef = useRef<number | null>(null);

  const showTransientWarning = useCallback((message: string) => {
    setWarningNotice(message);
    if (warningTimerRef.current !== null) {
      window.clearTimeout(warningTimerRef.current);
    }
    warningTimerRef.current = window.setTimeout(() => {
      setWarningNotice(null);
    }, 5000);
  }, []);

  const fetchExamState = useCallback(async (): Promise<ExamStatePayload | null> => {
    try {
      const response = await fetch("/api/exam/state", { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/");
        return null;
      }

      const raw = await response.json();
      if (raw?.status === "SUBMITTED" || (raw?.ok === false && raw?.status === "SUBMITTED")) {
        router.replace("/selesai");
        return null;
      }

      if (!response.ok) {
        throw new Error(raw?.message ?? "Gagal memuat data ujian.");
      }

      const payload: ExamStatePayload = raw?.ok === true && raw?.state ? raw.state : raw;
      if (payload.status === "SUBMITTED") {
        router.replace("/selesai");
        return null;
      }

      const offset = payload.serverNow - Date.now();
      setClockOffsetMs(offset);
      setExamState(payload);
      setRemainingExamSeconds(
        Math.max(0, Math.ceil((payload.expiresAt - (Date.now() + offset)) / 1000))
      );
      setLoadError(null);
      return payload;
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Terjadi gangguan koneksi saat memuat ujian."
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchExamState();
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      if (warningTimerRef.current !== null) {
        window.clearTimeout(warningTimerRef.current);
      }
    };
  }, [fetchExamState]);

  // Keep fullscreen state synchronized if already active before reload/mount.
  useEffect(() => {
    setIsFullscreen(Boolean(document.fullscreenElement));
  }, []);

  const flushAnswerQueue = useCallback((): Promise<boolean> => {
    if (flushPromiseRef.current) {
      return flushPromiseRef.current;
    }

    if (pendingQueueRef.current.size === 0) {
      return Promise.resolve(true);
    }

    const run = (async (): Promise<boolean> => {
      setSyncStatus("saving");

      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      try {
        while (pendingQueueRef.current.size > 0) {
          const nextEntry = pendingQueueRef.current.values().next().value as
            | PendingAnswer
            | undefined;
          if (!nextEntry) {
            break;
          }

          const response = await fetch("/api/exam/answer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(nextEntry),
          });

          if (response.status === 401) {
            pendingQueueRef.current.clear();
            setPendingCount(0);
            router.replace("/");
            return false;
          }

          if (response.status === 409) {
            pendingQueueRef.current.clear();
            setPendingCount(0);
            router.replace("/selesai");
            return false;
          }

          if (response.status === 423) {
            const data = await response.json().catch(() => ({}));
            if (typeof data.lockedUntil === "number") {
              setShowSubmitModal(false);
              setExamState((prev) => (prev ? { ...prev, lockedUntil: data.lockedUntil } : prev));
            }
            // Stop flushing while locked; retry after unlock or delay.
            throw new Error("LOCKED");
          }

          if (!response.ok) {
            throw new Error(`HTTP_${response.status}`);
          }

          // Remove only if the queued choice wasn't superseded while request was in flight.
          const currentQueued = pendingQueueRef.current.get(nextEntry.orderIndex);
          if (currentQueued && currentQueued.selectedOption === nextEntry.selectedOption) {
            pendingQueueRef.current.delete(nextEntry.orderIndex);
          }
          setPendingCount(pendingQueueRef.current.size);
          retryDelayRef.current = 2000;
        }

        setSyncStatus("saved");
        return true;
      } catch {
        setSyncStatus("offline");
        setPendingCount(pendingQueueRef.current.size);
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(retryDelayRef.current * 2, 15000);
        retryTimerRef.current = window.setTimeout(() => {
          flushAnswerQueue();
        }, delay);
        return false;
      } finally {
        flushPromiseRef.current = null;
      }
    })();

    flushPromiseRef.current = run;
    return run;
  }, [router]);

  // Server-synced exam countdown timer + automatic expiry finalization.
  useEffect(() => {
    if (!examState) {
      return;
    }

    const tick = () => {
      const serverNow = Date.now() + clockOffsetMs;
      const secs = Math.max(0, Math.ceil((examState.expiresAt - serverNow) / 1000));
      setRemainingExamSeconds(secs);

      if (secs <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        setIsSubmitting(true);
        flushAnswerQueue()
          .catch(() => false)
          .finally(() => {
            fetch("/api/exam/submit", { method: "POST" })
              .catch(() => {})
              .finally(() => {
                router.replace("/selesai");
              });
          });
      }
    };

    tick();
    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [examState, clockOffsetMs, router, flushAnswerQueue]);

  useEffect(() => {
    const handleOnline = () => {
      retryDelayRef.current = 2000;
      flushAnswerQueue();
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [flushAnswerQueue]);

  // Keep LockOverlay mounted until onUnlocked clears examState.lockedUntil so ExamRunner's
  // 500ms exam tick never races ahead of LockOverlay's unlock callback.
  const isLocked = examState?.lockedUntil != null;

  const handleSelectOption = (orderIndex: number, optionKey: OptionKey) => {
    if (!examState || isLocked || isSubmitting) {
      return;
    }

    setExamState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) =>
          q.orderIndex === orderIndex ? { ...q, selectedOption: optionKey } : q
        ),
      };
    });

    pendingQueueRef.current.set(orderIndex, { orderIndex, selectedOption: optionKey });
    setPendingCount(pendingQueueRef.current.size);
    flushAnswerQueue();
  };

  const handleViolation = useCallback(
    async (type: ViolationType, detail?: string) => {
      try {
        const response = await fetch("/api/exam/violation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, detail }),
        });

        if (response.status === 401) {
          router.replace("/");
          return;
        }
        if (response.status === 409) {
          router.replace("/selesai");
          return;
        }
        if (!response.ok) {
          return;
        }

        const data = (await response.json()) as {
          ok: boolean;
          violationCount: number;
          lockedUntil: number | null;
          violationsPerLock: number;
          debounced: boolean;
        };

        if (!data.ok) {
          return;
        }

        if (data.lockedUntil !== null) {
          setShowSubmitModal(false);
        }

        setExamState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            violationCount: data.violationCount,
            violationsPerLock: data.violationsPerLock,
            lockedUntil: data.lockedUntil,
          };
        });

        if (!data.debounced && !data.lockedUntil) {
          const cycleCount = data.violationCount % data.violationsPerLock;
          showTransientWarning(
            `Pelanggaran tercatat (${cycleCount}/${data.violationsPerLock} menuju kunci layar 1 menit): ${detail ?? type}`
          );
        }
      } catch {
        // Ignore transient network errors on violation reporting so student isn't disrupted.
      }
    },
    [router, showTransientWarning]
  );

  const requestFullscreenMode = async (enterGate = false) => {
    setFullscreenError(null);
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(Boolean(document.fullscreenElement) || !document.documentElement.requestFullscreen);
      if (enterGate) {
        setHasEnteredGate(true);
      }
    } catch {
      if (!document.fullscreenEnabled) {
        if (enterGate) {
          setHasEnteredGate(true);
        }
        setIsFullscreen(true);
        return;
      }
      setFullscreenError(
        "Browser menolak mode layar penuh. Silakan izinkan layar penuh dan klik tombol lagi."
      );
    }
  };

  const handleLockUnlocked = useCallback(async () => {
    setExamState((prev) => (prev ? { ...prev, lockedUntil: null } : prev));
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // If user gesture is required, fullscreen recovery prompt handles it cleanly.
    }
    setIsFullscreen(Boolean(document.fullscreenElement));
    flushAnswerQueue();
  }, [flushAnswerQueue]);

  const handleSubmitExam = async () => {
    if (isSubmitting || isLocked) return;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const flushed = await flushAnswerQueue();
      if (!flushed || pendingQueueRef.current.size > 0) {
        setIsSubmitting(false);
        setSubmitError(
          "Sebagian jawaban belum tersimpan ke server. Periksa koneksi lalu coba kumpulkan lagi."
        );
        return;
      }

      const response = await fetch("/api/exam/submit", { method: "POST" });
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.message ?? "Gagal mengumpulkan ujian.");
      }

      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen().catch(() => {});
      }
      router.replace("/selesai");
    } catch (error) {
      setIsSubmitting(false);
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Gagal mengumpulkan ujian. Periksa koneksi lalu coba lagi."
      );
    }
  };

  const subjectStats = useMemo(() => {
    const map = new Map<SubjectCode, { firstIndex: number; total: number; answered: number }>();
    for (const s of SUBJECTS) {
      map.set(s, { firstIndex: -1, total: 0, answered: 0 });
    }
    if (!examState) return map;

    examState.questions.forEach((q, idx) => {
      const entry = map.get(q.subject);
      if (!entry) return;
      if (entry.firstIndex === -1) {
        entry.firstIndex = idx;
      }
      entry.total += 1;
      if (q.selectedOption !== null) {
        entry.answered += 1;
      }
    });
    return map;
  }, [examState]);

  const answeredTotal = useMemo(
    () => examState?.questions.filter((q) => q.selectedOption !== null).length ?? 0,
    [examState]
  );

  if (loading) {
    return (
      <div className="exam-runner-wrapper min-h-screen flex items-center justify-center bg-slate-50 px-4 exam-no-print">
        <div className="rounded-2xl border border-slate-200 bg-white px-8 py-6 shadow-sm text-center space-y-2">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-700" />
          <p className="text-sm font-medium text-slate-700">Memuat ruang ujian...</p>
        </div>
      </div>
    );
  }

  if (loadError || !examState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 exam-no-print">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-sm text-center space-y-4">
          <h1 className="text-lg font-bold text-slate-900">Tidak Dapat Memuat Ujian</h1>
          <p className="text-sm text-rose-700">{loadError ?? "Sesi ujian tidak tersedia."}</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                fetchExamState();
              }}
              className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={() => router.replace("/")}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Ke Beranda
            </button>
          </div>
        </div>
      </div>
    );
  }

  const totalQuestions = examState.questions.length;
  const currentQuestion = examState.questions[activeIndex] ?? examState.questions[0];
  const violationsInCycle = isLocked
    ? examState.violationsPerLock
    : examState.violationCount % examState.violationsPerLock;

  // Entry gate before questions are visible.
  if (!hasEnteredGate) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-emerald-950 via-emerald-900 to-slate-100 px-4 py-10 exam-no-print select-none">
        <main className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xl space-y-6">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
                Tes Masuk SMP &amp; SMA Islam Mumtaz
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                Persiapan Masuk Ruang Ujian
              </h1>
            </div>
            <span className="rounded-lg bg-emerald-700 px-3 py-1 text-xs font-bold text-white">
              {examState.level}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Nama Peserta</p>
              <p className="font-semibold text-slate-900">{examState.studentName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Asal Sekolah</p>
              <p className="font-semibold text-slate-900">{examState.originSchool}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Kode Lanjut 4-Digit</p>
              <p className="font-mono text-base font-bold tracking-widest text-emerald-800">
                {examState.resumeCode}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-950 space-y-2">
            <p className="font-semibold">Perhatian Sebelum Memulai:</p>
            <ul className="list-disc list-inside space-y-1">
              <li>
                Ujian berjalan dalam <strong>mode layar penuh (Fullscreen)</strong> dan terdiri dari{" "}
                <strong>{totalQuestions} soal</strong> lintas 5 mata pelajaran.
              </li>
              <li>
                Dilarang berpindah tab, keluar layar penuh, split-screen, atau menekan pintasan
                salin/tempel/DevTools.
              </li>
              <li>
                Setiap <strong>{examState.violationsPerLock}x pelanggaran</strong> akan mengunci layar
                selama <strong>1 menit</strong> secara otomatis.
              </li>
              <li>
                Catat <strong>Kode Lanjut ({examState.resumeCode})</strong> untuk melanjutkan ujian jika
                terkendala jaringan.
              </li>
            </ul>
          </div>

          {fullscreenError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {fullscreenError}
            </div>
          )}

          <button
            type="button"
            onClick={() => requestFullscreenMode(true)}
            className="w-full rounded-xl bg-emerald-700 px-5 py-3.5 text-sm sm:text-base font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors cursor-pointer"
          >
            Masuk Layar Penuh &amp; Mulai Ujian
          </button>
        </main>
      </div>
    );
  }

  return (
    <div
      className="exam-runner-wrapper min-h-screen flex flex-col bg-slate-100 text-slate-900 select-none exam-no-print"
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onPaste={(e) => e.preventDefault()}
    >
      <AntiCheatGuard
        active={hasEnteredGate}
        isLocked={isLocked}
        isSubmitting={isSubmitting}
        onViolation={handleViolation}
        onFullscreenChange={setIsFullscreen}
        onBlockedShortcut={showTransientWarning}
      />

      {isLocked && examState.lockedUntil !== null && (
        <LockOverlay
          lockedUntil={examState.lockedUntil}
          clockOffsetMs={clockOffsetMs}
          violationCount={examState.violationCount}
          violationsPerLock={examState.violationsPerLock}
          isFullscreen={isFullscreen}
          onUnlocked={handleLockUnlocked}
        />
      )}

      {/* Re-enter fullscreen prompt when student exits fullscreen outside lockout */}
      {!isLocked && !isFullscreen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/90 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-slate-900 p-6 text-center text-white shadow-2xl space-y-4">
            <h2 className="text-lg font-bold">Mode Layar Penuh Diperlukan</h2>
            <p className="text-sm text-slate-300">
              Ujian hanya dapat dikerjakan dalam mode layar penuh. Klik tombol di bawah untuk
              melanjutkan pengerjaan soal.
            </p>
            {fullscreenError && <p className="text-xs text-rose-300">{fullscreenError}</p>}
            <button
              type="button"
              onClick={() => requestFullscreenMode(false)}
              className="w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
            >
              Lanjutkan Ujian (Masuk Layar Penuh)
            </button>
          </div>
        </div>
      )}

      {/* Top Exam Header */}
      <header className="sticky top-0 z-20 border-b border-emerald-800 bg-emerald-950 text-white shadow-sm">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 border border-amber-400/40 text-sm font-bold text-amber-300">
              {examState.level}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight">{examState.studentName}</p>
              <p className="truncate text-xs text-emerald-200/90">{examState.originSchool}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div
              className="rounded-lg border border-emerald-700 bg-emerald-900/90 px-2.5 py-1.5 text-xs"
              title="Kode Lanjut 4-digit untuk melanjutkan jika pindah perangkat/terputus"
            >
              <span className="text-emerald-200">Kode Lanjut: </span>
              <span className="font-mono font-bold tracking-widest text-amber-300">
                {examState.resumeCode}
              </span>
            </div>

            <div
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                violationsInCycle > 0
                  ? "border-rose-400/60 bg-rose-950/80 text-rose-200"
                  : "border-emerald-700 bg-emerald-900/90 text-emerald-100"
              }`}
            >
              Pelanggaran: {violationsInCycle}/{examState.violationsPerLock}
            </div>

            <div
              className={`rounded-lg border px-3 py-1.5 font-mono text-sm font-bold ${
                remainingExamSeconds <= 300
                  ? "border-rose-400 bg-rose-950 text-rose-200 animate-pulse"
                  : "border-amber-400/40 bg-emerald-900 text-amber-300"
              }`}
              aria-label="Sisa waktu ujian"
            >
              {formatCountdownMmSs(remainingExamSeconds)}
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              disabled={isSubmitting}
              className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors disabled:opacity-60 cursor-pointer"
            >
              Kumpulkan Ujian
            </button>
          </div>
        </div>

        {/* Subject Tabs */}
        <div className="border-t border-emerald-800/80 bg-emerald-900/70">
          <div className="mx-auto max-w-7xl px-3 sm:px-6 py-2 flex items-center gap-2 overflow-x-auto">
            {SUBJECTS.map((subjectCode) => {
              const stats = subjectStats.get(subjectCode);
              if (!stats || stats.total === 0) return null;
              const isCurrentSubject = currentQuestion?.subject === subjectCode;
              return (
                <button
                  key={subjectCode}
                  type="button"
                  onClick={() => {
                    if (stats.firstIndex >= 0) {
                      setActiveIndex(stats.firstIndex);
                    }
                  }}
                  className={`shrink-0 inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    isCurrentSubject
                      ? "bg-white text-emerald-950 shadow-sm"
                      : "bg-emerald-950/50 text-emerald-100 hover:bg-emerald-800/70"
                  }`}
                >
                  <span>{SUBJECT_LABELS[subjectCode]}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-mono ${
                      isCurrentSubject
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-emerald-800 text-emerald-200"
                    }`}
                  >
                    {stats.answered}/{stats.total}
                  </span>
                </button>
              );
            })}

            <div className="ml-auto shrink-0 text-xs font-medium text-emerald-100 pl-2">
              {syncStatus === "saving" && <span className="text-amber-300">Menyimpan...</span>}
              {syncStatus === "saved" && <span className="text-emerald-300">Tersimpan</span>}
              {syncStatus === "offline" && (
                <span className="text-rose-300">
                  Offline ({pendingCount} jawaban menunggu sinkron)
                </span>
              )}
            </div>
          </div>
        </div>
      </header>

      {warningNotice && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-3 sm:px-6">
          <div
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs sm:text-sm font-medium text-amber-950 shadow-sm"
          >
            {warningNotice}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Question Area */}
        <section className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm space-y-6">
          {currentQuestion && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center rounded-lg bg-emerald-700 px-3 py-1 text-xs font-bold text-white">
                    Soal {currentQuestion.orderIndex + 1} / {totalQuestions}
                  </span>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                    {currentQuestion.subjectLabel}
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  {currentQuestion.selectedOption
                    ? `Jawaban dipilih: ${currentQuestion.selectedOption}`
                    : "Belum dijawab"}
                </span>
              </div>

              <div className="text-base sm:text-lg leading-relaxed text-slate-900 whitespace-pre-line font-medium">
                {currentQuestion.questionText}
              </div>

              <div className="space-y-3" role="radiogroup" aria-label="Pilihan Jawaban">
                {currentQuestion.options.map((opt) => {
                  const selected = currentQuestion.selectedOption === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleSelectOption(currentQuestion.orderIndex, opt.key)}
                      className={`w-full text-left rounded-xl border p-4 transition-all flex items-start gap-3.5 cursor-pointer select-none ${
                        selected
                          ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/20"
                          : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${
                          selected
                            ? "bg-emerald-700 text-white"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {opt.key}
                      </span>
                      <span className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line">
                        {opt.text}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  &larr; Sebelumnya
                </button>

                {activeIndex < totalQuestions - 1 ? (
                  <button
                    type="button"
                    onClick={() => setActiveIndex((idx) => Math.min(totalQuestions - 1, idx + 1))}
                    className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors cursor-pointer"
                  >
                    Berikutnya &rarr;
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSubmitModal(true)}
                    className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors cursor-pointer"
                  >
                    Selesai &amp; Kumpulkan
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        {/* Navigator Sidebar (1-50) */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">Navigasi Nomor Soal</h2>
            <span className="text-xs font-semibold text-emerald-700">
              {answeredTotal}/{totalQuestions} Terjawab
            </span>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 lg:grid-cols-5 gap-2">
            {examState.questions.map((q, idx) => {
              const isActive = idx === activeIndex;
              const isAnswered = q.selectedOption !== null;
              return (
                <button
                  key={q.orderIndex}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Soal ${q.orderIndex + 1}${isAnswered ? ` dijawab ${q.selectedOption}` : ""}`}
                  className={`h-10 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center border ${
                    isActive
                      ? "border-amber-500 bg-amber-400 text-slate-950 ring-2 ring-amber-400/40"
                      : isAnswered
                        ? "border-emerald-600 bg-emerald-700 text-white hover:bg-emerald-800"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-white"
                  }`}
                >
                  {q.orderIndex + 1}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-amber-400 border border-amber-500" />
              Aktif
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-emerald-700" />
              Terjawab
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-slate-100 border border-slate-300" />
              Belum dijawab
            </span>
          </div>
        </aside>
      </main>

      {/* Submit Confirmation Modal */}
      {!isLocked && showSubmitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <h2 id="submit-modal-title" className="text-lg font-bold text-slate-900">
              Konfirmasi Pengumpulan Ujian
            </h2>
            <p className="text-sm text-slate-600">
              Anda telah menjawab{" "}
              <strong className="text-slate-900">
                {answeredTotal} dari {totalQuestions}
              </strong>{" "}
              soal.
            </p>
            {answeredTotal < totalQuestions && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                Masih ada <strong>{totalQuestions - answeredTotal} soal</strong> yang belum dijawab.
                Setelah dikumpulkan, jawaban tidak dapat diubah lagi.
              </div>
            )}
            {submitError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                {submitError}
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowSubmitModal(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Kembali Mengerjakan
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSubmitExam}
                className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? "Mengumpulkan..." : "Ya, Kumpulkan Sekarang"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
