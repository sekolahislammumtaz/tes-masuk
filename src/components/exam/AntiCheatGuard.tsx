"use client";

import { useEffect, useRef } from "react";
import type { ViolationType } from "@/lib/constants";
import {
  createViolationDebouncer,
  isSignificantViewportShrink,
  shouldBlockExamKeyEvent,
  type ViewportSize,
} from "@/lib/anticheat";

interface AntiCheatGuardProps {
  active: boolean;
  isLocked: boolean;
  isSubmitting: boolean;
  onViolation: (type: ViolationType, detail?: string) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
  onBlockedShortcut?: (reason: string) => void;
}

const CLIENT_DEBOUNCE_MS = 2000;
const DOCKED_DEVTOOLS_DIFF_PX = 160;

/**
 * Attaches Chromebook/browser anti-cheat listeners while an exam session is active.
 * Suppresses violation reporting during active lockouts or submission.
 */
export default function AntiCheatGuard({
  active,
  isLocked,
  isSubmitting,
  onViolation,
  onFullscreenChange,
  onBlockedShortcut,
}: AntiCheatGuardProps) {
  const activeRef = useRef(active);
  const isLockedRef = useRef(isLocked);
  const isSubmittingRef = useRef(isSubmitting);
  const onViolationRef = useRef(onViolation);
  const onFullscreenChangeRef = useRef(onFullscreenChange);
  const onBlockedShortcutRef = useRef(onBlockedShortcut);

  activeRef.current = active;
  isLockedRef.current = isLocked;
  isSubmittingRef.current = isSubmitting;
  onViolationRef.current = onViolation;
  onFullscreenChangeRef.current = onFullscreenChange;
  onBlockedShortcutRef.current = onBlockedShortcut;

  const debouncerRef = useRef(createViolationDebouncer(CLIENT_DEBOUNCE_MS));
  const initialViewportRef = useRef<ViewportSize>({ w: 0, h: 0 });

  useEffect(() => {
    if (!active) {
      return;
    }

    const captureBaseline = () => {
      initialViewportRef.current = {
        w: window.innerWidth,
        h: window.innerHeight,
      };
    };
    captureBaseline();

    const reportViolation = (type: ViolationType, detail?: string) => {
      if (!activeRef.current || isLockedRef.current || isSubmittingRef.current) {
        return;
      }
      if (!debouncerRef.current(Date.now())) {
        return;
      }
      onViolationRef.current(type, detail);
    };

    const checkDockedDevTools = (): boolean => {
      if (window.outerWidth <= 0 || window.outerHeight <= 0) {
        return false;
      }
      return (
        window.outerWidth - window.innerWidth > DOCKED_DEVTOOLS_DIFF_PX ||
        window.outerHeight - window.innerHeight > DOCKED_DEVTOOLS_DIFF_PX
      );
    };

    const handleFullscreenChange = () => {
      const inFullscreen = Boolean(document.fullscreenElement);
      onFullscreenChangeRef.current?.(inFullscreen);

      if (inFullscreen) {
        requestAnimationFrame(() => {
          captureBaseline();
        });
      } else {
        reportViolation("EXIT_FULLSCREEN", "Keluar dari mode layar penuh");
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        reportViolation("TAB_SWITCH", "Berpindah tab atau meminimalkan jendela");
      }
    };

    const handleWindowBlur = () => {
      reportViolation("WINDOW_BLUR", "Fokus jendela ujian berpindah");
    };

    const handleResize = () => {
      const current: ViewportSize = { w: window.innerWidth, h: window.innerHeight };

      if (checkDockedDevTools()) {
        reportViolation("DEVTOOLS", "Selisih dimensi luar/dalam jendela melebihi 160px");
        return;
      }

      if (document.fullscreenElement) {
        // Keep baseline up to date if the fullscreen viewport expands (e.g. initial enter).
        if (
          current.w >= initialViewportRef.current.w &&
          current.h >= initialViewportRef.current.h
        ) {
          initialViewportRef.current = current;
          return;
        }
      }

      if (isSignificantViewportShrink(initialViewportRef.current, current)) {
        reportViolation(
          "SPLIT_SCREEN",
          `Ukuran layar menyusut dari ${initialViewportRef.current.w}x${initialViewportRef.current.h} ke ${current.w}x${current.h}`
        );
      }
    };

    const preventInteraction = (event: Event) => {
      event.preventDefault();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const verdict = shouldBlockExamKeyEvent({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });

      if (verdict.blocked) {
        event.preventDefault();
        event.stopPropagation();
        if (verdict.reason) {
          onBlockedShortcutRef.current?.(verdict.reason);
        }
        reportViolation("SHORTCUT_BLOCKED", verdict.reason ?? event.key);
      }
    };

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!activeRef.current || isSubmittingRef.current) {
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    document.addEventListener("contextmenu", preventInteraction);
    document.addEventListener("copy", preventInteraction);
    document.addEventListener("cut", preventInteraction);
    document.addEventListener("paste", preventInteraction);
    document.addEventListener("selectstart", preventInteraction);
    document.addEventListener("dragstart", preventInteraction);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("resize", handleResize);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("beforeunload", handleBeforeUnload);

    const devToolsInterval = window.setInterval(() => {
      if (checkDockedDevTools()) {
        reportViolation("DEVTOOLS", "Terdeteksi panel DevTools terpasang pada jendela");
      }
    }, 2500);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("contextmenu", preventInteraction);
      document.removeEventListener("copy", preventInteraction);
      document.removeEventListener("cut", preventInteraction);
      document.removeEventListener("paste", preventInteraction);
      document.removeEventListener("selectstart", preventInteraction);
      document.removeEventListener("dragstart", preventInteraction);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.clearInterval(devToolsInterval);
    };
  }, [active]);

  return null;
}
