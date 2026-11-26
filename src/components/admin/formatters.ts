import { SUBJECTS, SUBJECT_LABELS, type SubjectCode } from "@/lib/constants";

const jakartaFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const jakartaShortFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Formats epoch milliseconds into an `Asia/Jakarta` date-time string. */
export function formatWib(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return "—";
  }
  return `${jakartaFormatter.format(new Date(ms))} WIB`;
}

/** Formats epoch milliseconds into a compact `Asia/Jakarta` date-time string. */
export function formatWibShort(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return "—";
  }
  return jakartaShortFormatter.format(new Date(ms));
}

/** Formats remaining milliseconds as `MM:SS` or `HH:MM:SS`. */
export function formatRemainingDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "00:00";
  }
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export const SUBJECT_SHORT_LABELS: Record<SubjectCode, string> = {
  MATEMATIKA: "MTK",
  BAHASA_INDONESIA: "B. Ind",
  BAHASA_INGGRIS: "B. Ing",
  IPAS: "IPAS",
  AGAMA_ISLAM: "PAI",
};

export const VIOLATION_LABELS: Record<string, string> = {
  TAB_SWITCH: "Pindah Tab / Aplikasi",
  WINDOW_BLUR: "Jendela Tidak Fokus",
  EXIT_FULLSCREEN: "Keluar Layar Penuh",
  SPLIT_SCREEN: "Layar Terbagi / Resize",
  SHORTCUT_BLOCKED: "Pintasan Diblokir",
  DEVTOOLS: "DevTools Terdeteksi",
};

export function getSubjectLabel(code: SubjectCode): string {
  return SUBJECT_LABELS[code] ?? code;
}

export { SUBJECTS, SUBJECT_LABELS };
