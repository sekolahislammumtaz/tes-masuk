import { describe, it, expect } from "vitest";
import {
  shouldBlockExamKeyEvent,
  isDockedDevToolsOpen,
  isSignificantViewportShrink,
  createViolationDebouncer,
  formatCountdownMmSs,
} from "@/lib/anticheat";

function keyEvent(
  key: string,
  mods: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  }> = {}
) {
  return {
    key,
    ctrlKey: mods.ctrlKey ?? false,
    metaKey: mods.metaKey ?? false,
    shiftKey: mods.shiftKey ?? false,
    altKey: mods.altKey ?? false,
  };
}

describe("shouldBlockExamKeyEvent", () => {
  it("blocks DevTools, reload, print, clipboard, tab, and window shortcuts", () => {
    expect(shouldBlockExamKeyEvent(keyEvent("F12")).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("F5")).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("PrintScreen")).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("I", { ctrlKey: true, shiftKey: true })).blocked).toBe(
      true
    );
    expect(shouldBlockExamKeyEvent(keyEvent("j", { ctrlKey: true, shiftKey: true })).blocked).toBe(
      true
    );
    expect(shouldBlockExamKeyEvent(keyEvent("c", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("v", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("x", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("u", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("p", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("r", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("t", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("w", { ctrlKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("c", { metaKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("Tab", { altKey: true })).blocked).toBe(true);
    expect(shouldBlockExamKeyEvent(keyEvent("F4", { altKey: true })).blocked).toBe(true);
  });

  it("includes a human-readable reason when blocked", () => {
    const res = shouldBlockExamKeyEvent(keyEvent("F12"));
    expect(res.blocked).toBe(true);
    expect(res.reason).toBeTruthy();
  });

  it("allows normal navigation and accessibility keys", () => {
    expect(shouldBlockExamKeyEvent(keyEvent("ArrowRight"))).toEqual({ blocked: false });
    expect(shouldBlockExamKeyEvent(keyEvent("ArrowLeft"))).toEqual({ blocked: false });
    expect(shouldBlockExamKeyEvent(keyEvent("Enter"))).toEqual({ blocked: false });
    expect(shouldBlockExamKeyEvent(keyEvent("Tab"))).toEqual({ blocked: false });
    expect(shouldBlockExamKeyEvent(keyEvent("a"))).toEqual({ blocked: false });
    expect(shouldBlockExamKeyEvent(keyEvent("1"))).toEqual({ blocked: false });
  });
});

describe("isDockedDevToolsOpen", () => {
  it("returns false in normal fullscreen, 125%/150% browser zoom, non-fullscreen, and invalid dims", () => {
    // Normal fullscreen 1366x768
    expect(
      isDockedDevToolsOpen({
        outerW: 1366,
        outerH: 768,
        innerW: 1366,
        innerH: 768,
        isFullscreen: true,
      })
    ).toBe(false);

    // 125% zoom in fullscreen (both axes scale proportionally by 1/1.25)
    expect(
      isDockedDevToolsOpen({
        outerW: 1366,
        outerH: 768,
        innerW: Math.round(1366 / 1.25),
        innerH: Math.round(768 / 1.25),
        isFullscreen: true,
      })
    ).toBe(false);

    // 150% zoom in fullscreen (both axes scale proportionally by 1/1.5)
    expect(
      isDockedDevToolsOpen({
        outerW: 1366,
        outerH: 768,
        innerW: Math.round(1366 / 1.5),
        innerH: Math.round(768 / 1.5),
        isFullscreen: true,
      })
    ).toBe(false);

    // Non-fullscreen returns false even when outer/inner differ
    expect(
      isDockedDevToolsOpen({
        outerW: 1366,
        outerH: 768,
        innerW: 900,
        innerH: 768,
        isFullscreen: false,
      })
    ).toBe(false);

    // Invalid/zero dimensions return false
    expect(
      isDockedDevToolsOpen({
        outerW: 0,
        outerH: 768,
        innerW: 900,
        innerH: 768,
        isFullscreen: true,
      })
    ).toBe(false);
  });

  it("returns true for side-docked and bottom-docked DevTools in fullscreen", () => {
    // Side-docked DevTools (400px wide)
    expect(
      isDockedDevToolsOpen({
        outerW: 1366,
        outerH: 768,
        innerW: 966,
        innerH: 768,
        isFullscreen: true,
      })
    ).toBe(true);

    // Bottom-docked DevTools (250px tall)
    expect(
      isDockedDevToolsOpen({
        outerW: 1366,
        outerH: 768,
        innerW: 1366,
        innerH: 518,
        isFullscreen: true,
      })
    ).toBe(true);
  });
});

describe("isSignificantViewportShrink", () => {
  it("returns false for minor viewport variations within threshold", () => {
    expect(isSignificantViewportShrink({ w: 1366, h: 768 }, { w: 1366, h: 768 })).toBe(false);
    expect(isSignificantViewportShrink({ w: 1366, h: 768 }, { w: 1200, h: 650 })).toBe(false);
    // Exact boundary: 1000 * 0.85 = 850, 1000 * 0.8 = 800
    expect(isSignificantViewportShrink({ w: 1000, h: 1000 }, { w: 850, h: 800 })).toBe(false);
  });

  it("returns true when width shrinks below 85% or height shrinks below 80% (split screen)", () => {
    expect(isSignificantViewportShrink({ w: 1000, h: 1000 }, { w: 849, h: 1000 })).toBe(true);
    expect(isSignificantViewportShrink({ w: 1000, h: 1000 }, { w: 1000, h: 799 })).toBe(true);
    expect(isSignificantViewportShrink({ w: 1366, h: 768 }, { w: 683, h: 768 })).toBe(true);
  });

  it("handles zero or invalid initial dimensions safely", () => {
    expect(isSignificantViewportShrink({ w: 0, h: 768 }, { w: 500, h: 500 })).toBe(false);
    expect(isSignificantViewportShrink({ w: 1366, h: 0 }, { w: 500, h: 500 })).toBe(false);
  });
});

describe("createViolationDebouncer", () => {
  it("allows first event, blocks within cooldown, and allows after cooldown expires", () => {
    const canReport = createViolationDebouncer(2000);

    expect(canReport(1000)).toBe(true);
    expect(canReport(1500)).toBe(false);
    expect(canReport(2999)).toBe(false);
    expect(canReport(3000)).toBe(true);
    expect(canReport(4500)).toBe(false);
    expect(canReport(5000)).toBe(true);
  });
});

describe("formatCountdownMmSs", () => {
  it("formats seconds cleanly as MM:SS including >=60m and clamping negatives", () => {
    expect(formatCountdownMmSs(60)).toBe("01:00");
    expect(formatCountdownMmSs(0)).toBe("00:00");
    expect(formatCountdownMmSs(-5)).toBe("00:00");
    expect(formatCountdownMmSs(5400)).toBe("90:00");
  });
});
