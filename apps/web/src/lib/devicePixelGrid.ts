// Icon sizes used across the chrome (size-3, size-[13px], size-3.5, size-4) and the icon line.
const ICON_SIZES = [12, 13, 14, 16] as const;
// 4 whole screen px at his zoom (3.456 px per CSS px); he tried 3.5 on 2026-11-27 and went back
// to 4 on 2026-11-28.
const ICON_STROKE = 4 / 3.456;
// The composer's + (18px, the largest chrome icon): 5 screen px at his zoom. 4 (the shared line)
// read too thin and 6 too thick (his asks 2026-12-09).
const ICON_STROKE_BOLD = 5 / 3.456;
const SEPARATOR_BASE = 2 / 3;
// 1.5px (5 screen px at his 3.456); 2px read too thick.
const MINIMAP_STRIP_HEIGHT = 1.5;

/**
 * An icon is sharp when its 24-unit grid lands on whole screen pixels (24, 48, 72… device px).
 * Use that box when it is within 1px of the design size, else the nearest whole-pixel box.
 */
export function crispIconBox(size: number, dpr: number): number {
  const perUnit = Math.round((size * dpr) / 24);
  const gridBox = (perUnit * 24) / dpr;
  if (perUnit >= 1 && Math.abs(gridBox - size) <= 1) return gridBox;
  return Math.max(1, Math.round(size * dpr)) / dpr;
}

export function crispStroke(width: number, dpr: number): number {
  return Math.max(1, Math.round(width * dpr)) / dpr;
}

/** Like crispStroke, but to the nearest half screen pixel. */
export function halfPixelStroke(width: number, dpr: number): number {
  return Math.max(1, Math.round(width * dpr * 2) / 2) / dpr;
}

/** The 2/3px line floored to whole screen pixels (at least one). The 0.1 keeps Chromium's floor off the edge. */
export function crispSeparator(dpr: number): number {
  return (Math.max(1, Math.floor(SEPARATOR_BASE * dpr + 0.01)) + 0.1) / dpr;
}

function apply(root: HTMLElement, dpr: number): void {
  for (const size of ICON_SIZES) {
    root.style.setProperty(`--icon-box-${size}`, `${crispIconBox(size, dpr)}px`);
  }
  root.style.setProperty("--icon-stroke", `${halfPixelStroke(ICON_STROKE, dpr)}px`);
  root.style.setProperty("--icon-stroke-bold", `${halfPixelStroke(ICON_STROKE_BOLD, dpr)}px`);
  root.style.setProperty("--separator-width", `${crispSeparator(dpr)}px`);
  // Whole screen pixels, so layout snapping can't draw some chat minimap strips a pixel thinner.
  root.style.setProperty("--minimap-strip-height", `${crispStroke(MINIMAP_STRIP_HEIGHT, dpr)}px`);
}

/** Zoom changes devicePixelRatio, so re-snap whenever the resolution query stops matching. */
export function startDevicePixelGrid(root: HTMLElement = document.documentElement): void {
  const update = () => {
    const dpr = window.devicePixelRatio || 1;
    apply(root, dpr);
    window
      .matchMedia(`(resolution: ${dpr}dppx)`)
      .addEventListener("change", update, { once: true });
  };
  update();
}
