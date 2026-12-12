import * as Electron from "electron";

interface WindowBlurAddon {
  readonly setWindowBackgroundBlurRadius: (
    windowNumber: number,
    radius: number,
    nativeWindowHandle: Buffer,
  ) => number;
  // Missing from builds before the backdrop layer.
  readonly setWindowBackdropBlur?: (nativeWindowHandle: Buffer, radius: number) => void;
  // Missing from builds before the sidebar glass.
  readonly setSidebarGlass?: (
    nativeWindowHandle: Buffer,
    left: number,
    rgb: number,
    right?: number,
  ) => void;
}

// The window server's blur stops at 60 points; the backdrop layer keeps going. Its radius is a
// different scale: measured over the same stripes, 0.32× matches the window server's (19 ≈ 60,
// 16 ≈ 50), so a saved setting looks the same as before.
const BACKDROP_RADIUS_PER_POINT = 0.32;

// The window server blur radius last set per window, so the legacy path is only cleared when it
// was actually used.
const windowServerBlurRadius = new WeakMap<Electron.BrowserWindow, number>();

// Loaded once; null when no build of native/window-blur exists (blur is then skipped).
let addon: WindowBlurAddon | null | undefined;

function loadAddon(candidatePaths: ReadonlyArray<string>): WindowBlurAddon | null {
  if (addon !== undefined) return addon;
  addon = null;
  for (const candidatePath of candidatePaths) {
    try {
      const module = { exports: {} as Partial<WindowBlurAddon> };
      process.dlopen(module, candidatePath);
      if (typeof module.exports.setWindowBackgroundBlurRadius === "function") {
        addon = module.exports as WindowBlurAddon;
        break;
      }
    } catch {
      // Try the next location.
    }
  }
  return addon;
}

/**
 * Blurs the desktop behind a transparent window (macOS). The window number is the CGWindowID in
 * Electron's media source id ("window:<id>:0").
 */
export function setWindowBackgroundBlur(
  window: Electron.BrowserWindow,
  radius: number,
  candidatePaths: ReadonlyArray<string>,
): void {
  if (window.isDestroyed()) return;
  const blur = loadAddon(candidatePaths);
  if (!blur) return;
  const windowNumber = Number(window.getMediaSourceId().split(":")[1]);
  if (!Number.isInteger(windowNumber) || windowNumber <= 0) return;
  const points = Math.max(0, Math.round(radius));
  if (blur.setWindowBackdropBlur) {
    if ((windowServerBlurRadius.get(window) ?? 0) > 0) {
      blur.setWindowBackgroundBlurRadius(windowNumber, 0, window.getNativeWindowHandle());
      windowServerBlurRadius.set(window, 0);
    }
    blur.setWindowBackdropBlur(window.getNativeWindowHandle(), points * BACKDROP_RADIUS_PER_POINT);
    return;
  }
  blur.setWindowBackgroundBlurRadius(windowNumber, points, window.getNativeWindowHandle());
  windowServerBlurRadius.set(window, points);
}

/**
 * AppKit's own sidebar glass (macOS 27), `left` points wide from the window's left edge and its
 * inspector glass `right` points wide from the right edge, over the solid colour `rgb` (0xRRGGBB);
 * both 0 hides it. False when the add-on can't draw it.
 */
export function setWindowSidebarGlass(
  window: Electron.BrowserWindow,
  left: number,
  right: number,
  rgb: number,
  candidatePaths: ReadonlyArray<string>,
): boolean {
  if (window.isDestroyed()) return false;
  const glass = loadAddon(candidatePaths);
  if (!glass?.setSidebarGlass) return false;
  glass.setSidebarGlass(
    window.getNativeWindowHandle(),
    Math.max(0, left),
    rgb >>> 0,
    Math.max(0, right),
  );
  return true;
}
