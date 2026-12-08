import { describe, expect, it } from "vite-plus/test";

import { createTabSwipeTracker, surfaceShortcutActionForKey } from "./RightPanelTabs";

function shortcutEvent(
  key: string,
  overrides: Partial<Parameters<typeof surfaceShortcutActionForKey>[1]> = {},
): Parameters<typeof surfaceShortcutActionForKey>[1] {
  return {
    key,
    altKey: false,
    ctrlKey: false,
    defaultPrevented: false,
    isComposing: false,
    metaKey: false,
    ...overrides,
  };
}

describe("surface shortcuts", () => {
  const actions = [
    { shortcut: "B", available: true, label: "Browser" },
    { shortcut: "D", available: false, label: "Diff" },
    { shortcut: "T", available: true, label: "Terminal" },
    { shortcut: "M", available: true, label: "Device" },
  ] as const;

  it("falls back to the physical key when the layout types a non-Latin letter or mark", () => {
    // Ukrainian layout: the B key types "и".
    expect(surfaceShortcutActionForKey(actions, shortcutEvent("\u0438", { code: "KeyB" }))).toBe(
      actions[0],
    );
    // Greek layout: the B key types "β".
    expect(surfaceShortcutActionForKey(actions, shortcutEvent("\u03b2", { code: "KeyB" }))).toBe(
      actions[0],
    );
    // Thai layout: the B key types the vowel sign "\u0e34", a combining mark.
    expect(surfaceShortcutActionForKey(actions, shortcutEvent("\u0e34", { code: "KeyB" }))).toBe(
      actions[0],
    );
    // Arabic (101) layout: the B key types lam alef "\u0644\u0627", two code points.
    expect(
      surfaceShortcutActionForKey(actions, shortcutEvent("\u0644\u0627", { code: "KeyB" })),
    ).toBe(actions[0]);
    // Ukrainian layout: the D key types "\u0432", but the Diff surface is unavailable.
    expect(
      surfaceShortcutActionForKey(actions, shortcutEvent("\u0432", { code: "KeyD" })),
    ).toBeNull();
  });
});

describe("tab swipe tracker", () => {
  const swipe = (track: (deltaX: number, at: number) => void, deltas: number[], startAt = 0) =>
    deltas.forEach((delta, index) => track(delta, startAt + index * 16));

  it("steps one tab per swipe, momentum included", () => {
    const steps: number[] = [];
    const track = createTabSwipeTracker((direction) => steps.push(direction));
    // A push, then the decaying momentum macOS sends after the fingers lift.
    swipe(track, [4, 12, 24, 30, 28, 22, 16, 12, 9, 6, 4, 3, 2, 1, 1]);
    expect(steps).toEqual([1]);
  });

  it("counts a swipe after a pause, and a fresh push during momentum, as the next one", () => {
    const steps: number[] = [];
    const track = createTabSwipeTracker((direction) => steps.push(direction));
    swipe(track, [-20, -30, -10, -4]);
    swipe(track, [-25, -30], 1000);
    swipe(track, [20, 30, 6, 3, 30, 30], 2000);
    expect(steps).toEqual([-1, -1, 1, 1]);
  });

  it("ignores sideways travel below the threshold", () => {
    const steps: number[] = [];
    const track = createTabSwipeTracker((direction) => steps.push(direction));
    swipe(track, [3, 5, 6, 4, 2]);
    expect(steps).toEqual([]);
  });
});
