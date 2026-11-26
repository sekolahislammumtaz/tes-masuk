export const LEVELS = ["SMP", "SMA"] as const;
export type ExamLevel = (typeof LEVELS)[number];

export const SUBJECTS = [
  "MATEMATIKA",
  "BAHASA_INDONESIA",
  "BAHASA_INGGRIS",
  "IPAS",
  "AGAMA_ISLAM",
] as const;
export type SubjectCode = (typeof SUBJECTS)[number];

export const SUBJECT_LABELS: Record<SubjectCode, string> = {
  MATEMATIKA: "Matematika",
  BAHASA_INDONESIA: "Bahasa Indonesia",
  BAHASA_INGGRIS: "Bahasa Inggris",
  IPAS: "IPAS",
  AGAMA_ISLAM: "Agama Islam",
};

export const OPTION_KEYS = ["A", "B", "C", "D"] as const;
export type OptionKey = (typeof OPTION_KEYS)[number];

export const VIOLATION_TYPES = [
  "TAB_SWITCH",
  "WINDOW_BLUR",
  "EXIT_FULLSCREEN",
  "SPLIT_SCREEN",
  "SHORTCUT_BLOCKED",
  "DEVTOOLS",
] as const;
export type ViolationType = (typeof VIOLATION_TYPES)[number];

export const DEFAULT_QUESTIONS_PER_SUBJECT = 10;
export const DEFAULT_VIOLATIONS_PER_LOCK = 3;
export const DEFAULT_LOCK_DURATION_SECONDS = 60;
