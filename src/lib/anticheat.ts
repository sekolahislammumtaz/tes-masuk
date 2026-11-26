export interface ExamKeyEventInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface KeyBlockResult {
  blocked: boolean;
  reason?: string;
}

export interface ViewportSize {
  w: number;
  h: number;
}

export interface DockedDevToolsDims {
  outerW: number;
  outerH: number;
  innerW: number;
  innerH: number;
  isFullscreen: boolean;
}

const DOCKED_DEVTOOLS_DIFF_PX = 160;
const DOCKED_DEVTOOLS_RATIO_DELTA = 0.12;

const CTRL_OR_META_BLOCKED_KEYS = new Set([
  "a",
  "c",
  "f",
  "g",
  "h",
  "j",
  "k",
  "l",
  "n",
  "o",
  "p",
  "r",
  "s",
  "t",
  "u",
  "v",
  "w",
  "x",
]);

const CTRL_SHIFT_BLOCKED_KEYS = new Set([
  "c",
  "delete",
  "i",
  "j",
  "k",
  "n",
  "r",
  "s",
  "t",
]);

/**
 * Determines whether a keyboard event during an active exam should be blocked
 * and flagged as a shortcut violation on Chromebook/desktop browsers.
 */
export function shouldBlockExamKeyEvent(e: ExamKeyEventInput): KeyBlockResult {
  const keyLower = e.key.toLowerCase();

  if (e.key === "F12") {
    return { blocked: true, reason: "Tombol DevTools (F12) dinonaktifkan selama ujian." };
  }
  if (e.key === "F5") {
    return { blocked: true, reason: "Tombol muat ulang (F5) dinonaktifkan selama ujian." };
  }
  if (e.key === "F11") {
    return { blocked: true, reason: "Tombol ubah layar penuh (F11) dinonaktifkan selama ujian." };
  }
  if (e.key === "PrintScreen") {
    return { blocked: true, reason: "Tangkapan layar (PrintScreen) dinonaktifkan selama ujian." };
  }
  if (e.key === "ContextMenu") {
    return { blocked: true, reason: "Menu konteks dinonaktifkan selama ujian." };
  }

  if (e.altKey) {
    if (
      keyLower === "tab" ||
      keyLower === "f4" ||
      keyLower === "arrowleft" ||
      keyLower === "arrowright"
    ) {
      return {
        blocked: true,
        reason: `Kombinasi Alt+${e.key} dinonaktifkan selama ujian.`,
      };
    }
  }

  if (e.ctrlKey || e.metaKey) {
    if (e.shiftKey && CTRL_SHIFT_BLOCKED_KEYS.has(keyLower)) {
      return {
        blocked: true,
        reason: `Pintasan sistem (${e.metaKey ? "Search/Cmd" : "Ctrl"}+Shift+${e.key.toUpperCase()}) dinonaktifkan.`,
      };
    }
    if (CTRL_OR_META_BLOCKED_KEYS.has(keyLower)) {
      return {
        blocked: true,
        reason: `Pintasan (${e.metaKey ? "Search/Cmd" : "Ctrl"}+${e.key.toUpperCase()}) dinonaktifkan selama ujian.`,
      };
    }
  }

  return { blocked: false };
}

/**
 * Detects docked DevTools in fullscreen mode by checking that at least one axis shrunk by >160px
 * AND the width/height scale ratios diverge (ignoring proportional browser zoom like 125%/150%).
 */
export function isDockedDevToolsOpen(dims: DockedDevToolsDims): boolean {
  const { outerW, outerH, innerW, innerH, isFullscreen } = dims;
  if (!isFullscreen || outerW <= 0 || outerH <= 0 || innerW <= 0 || innerH <= 0) {
    return false;
  }
  const hasLargeDiff =
    outerW - innerW > DOCKED_DEVTOOLS_DIFF_PX || outerH - innerH > DOCKED_DEVTOOLS_DIFF_PX;
  if (!hasLargeDiff) {
    return false;
  }
  const ratioDelta = Math.abs(innerW / outerW - innerH / outerH);
  return ratioDelta > DOCKED_DEVTOOLS_RATIO_DELTA;
}

/**
 * Detects split-screen or significant window shrinkage against initial fullscreen dimensions.
 * Returns true if width drops below 85% or height drops below 80% of the baseline.
 */
export function isSignificantViewportShrink(
  initial: ViewportSize,
  current: ViewportSize
): boolean {
  if (initial.w <= 0 || initial.h <= 0) {
    return false;
  }
  return current.w < initial.w * 0.85 || current.h < initial.h * 0.8;
}

/**
 * Creates a client-side cooldown gate that allows at most one violation report per cooldownMs.
 */
export function createViolationDebouncer(cooldownMs: number): (nowMs: number) => boolean {
  let lastTriggeredAt: number | null = null;
  return (nowMs: number): boolean => {
    if (lastTriggeredAt === null || nowMs - lastTriggeredAt >= cooldownMs) {
      lastTriggeredAt = nowMs;
      return true;
    }
    return false;
  };
}

/** Formats non-negative remaining seconds as MM:SS (supports >59 minutes such as 90:00). */
export function formatCountdownMmSs(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
