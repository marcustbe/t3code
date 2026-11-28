import type { ClientSettings } from "@t3tools/contracts/settings";

// Upstream's grain: fractal noise drawn at 3.5% (index.css). The setting scales that strength.
const UPSTREAM_GRAIN_OPACITY = 0.035;
// Sidebar rows pad their own content 8px; the rest of the side padding is the rows' inset.
const SIDEBAR_ROW_CONTENT_INSET = 8;
// Sidebar side padding keeps the on-screen size it has at app 120% (Chromium 144%) at every window
// zoom, so ⌘+ grows the sidebar's content but not its edge gap. Plain web pages have no zoom bridge.
const SIDEBAR_SIDE_PADDING_REFERENCE_ZOOM = 1.44;

/** CSS px that keep `padding` at its reference-zoom screen size, snapped to whole screen pixels. */
export function zoomStableSidebarPadding(padding: number, zoom: number, dpr: number): number {
  const screenPixels = Math.round(((padding * SIDEBAR_SIDE_PADDING_REFERENCE_ZOOM) / zoom) * dpr);
  return screenPixels / dpr;
}

function readWindowZoom(): number {
  return window.desktopBridge?.getWindowZoomFactor?.() ?? SIDEBAR_SIDE_PADDING_REFERENCE_ZOOM;
}

/** Writes the sidebar's side padding for the current window zoom; re-run when the zoom changes. */
export function applySidebarSidePadding(
  root: HTMLElement,
  settings: Pick<ClientSettings, "sidebarSidePadding" | "windowTopPadding">,
): void {
  const style = root.style;
  const side = zoomStableSidebarPadding(
    settings.sidebarSidePadding,
    readWindowZoom(),
    window.devicePixelRatio || 1,
  );
  style.setProperty("--sidebar-side-padding", `${side}px`);
  style.setProperty("--sidebar-side-inset", `${Math.max(0, side - SIDEBAR_ROW_CONTENT_INSET)}px`);
  style.setProperty(
    "--sidebar-row-content-inset",
    `${Math.min(SIDEBAR_ROW_CONTENT_INSET, side)}px`,
  );
  // The window buttons are native, so the desktop app places them (and sizes the top bar to them).
  void window.desktopBridge?.setWindowButtonInsets?.({
    top: settings.windowTopPadding,
    left: side,
  });
}

const TEXT_WEIGHTS = [
  ["light", 300],
  ["normal", 400],
  ["book", 450],
  ["medium", 500],
  ["semibold", 600],
  ["bold", 700],
] as const;

function grainImage(percent: number): string {
  if (percent <= 0) return "none";
  const opacity = ((UPSTREAM_GRAIN_OPACITY * percent) / 100).toFixed(4);
  const svg = `<svg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(#n)' opacity='${opacity}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Writes Settings › Appearance's colours, grain, top bar blur and opacity, text strength and edge paddings onto the document. */
export function applyAppearanceLayout(root: HTMLElement, settings: ClientSettings): void {
  const style = root.style;
  style.setProperty("--surface-grain", grainImage(settings.backgroundGrain));
  style.setProperty("--surface-grain-size", "256px 256px");
  style.setProperty("--top-bar-blur", `${settings.topBarBlur}px`);
  style.setProperty("--top-bar-opacity", `${settings.topBarOpacity}%`);
  style.setProperty("--primary-text-strength", `${settings.primaryTextStrength}%`);
  for (const [suffix, opacity] of [
    ["", settings.sidebarTextOpacity],
    ["-dark", settings.sidebarTextOpacityDark],
  ] as const) {
    style.setProperty(`--sidebar-text-alpha${suffix}`, `${opacity}%`);
    style.setProperty(`--sidebar-muted-text-alpha${suffix}`, `${Math.round(opacity * 0.8125)}%`);
  }
  style.setProperty("--text-tracking", `${settings.letterSpacing / 1000}em`);
  // Text weight sets regular text and moves every other interface weight by the same step, so
  // headings stay a step above body text. Unset at 400 so Tailwind's own values apply; chat text
  // keeps its own weight.
  const weightShift = settings.fontWeightInterface - 400;
  for (const [name, weight] of TEXT_WEIGHTS) {
    if (weightShift === 0) style.removeProperty(`--font-weight-${name}`);
    else
      style.setProperty(
        `--font-weight-${name}`,
        String(Math.min(1000, Math.max(1, weight + weightShift))),
      );
  }
  // The user bubble: its own colour per appearance (or the theme's), faded by its opacity. Unset at
  // the defaults so themes keep their own --message-surface; index.css picks light or dark.
  const bubble = (color: string) =>
    color === "" && settings.messageBubbleOpacity >= 100
      ? null
      : `color-mix(in srgb, ${color || "var(--message-surface)"} ${settings.messageBubbleOpacity}%, transparent)`;
  for (const [variable, color] of [
    ["--message-bubble-light", settings.messageBubbleColor],
    ["--message-bubble-dark", settings.messageBubbleColorDark],
  ] as const) {
    const value = bubble(color);
    if (value === null) style.removeProperty(variable);
    else style.setProperty(variable, value);
  }
  style.removeProperty("--message-bubble");
  // Surface colours: each set one is a variable plus a token in data-surface-colors, which index.css
  // matches per appearance so the default palette stays untouched where none is set.
  const surfaceColors = [
    ["sidebar-light", settings.sidebarColor],
    ["sidebar-dark", settings.sidebarColorDark],
    ["main-light", settings.mainAreaColor],
    ["main-dark", settings.mainAreaColorDark],
    ["panel-light", settings.rightPanelColor],
    ["panel-dark", settings.rightPanelColorDark],
  ] as const;
  for (const [slot, color] of surfaceColors) {
    if (color === "") style.removeProperty(`--user-${slot}`);
    else style.setProperty(`--user-${slot}`, color);
  }
  const setSlots = surfaceColors.filter(([, color]) => color !== "").map(([slot]) => slot);
  if (setSlots.length === 0) delete root.dataset.surfaceColors;
  else root.dataset.surfaceColors = setSlots.join(" ");
  applySidebarSidePadding(root, settings);
  style.setProperty("--sidebar-bottom-padding", `${settings.sidebarBottomPadding}px`);
  style.setProperty("--topbar-side-padding", `${settings.topBarSidePadding}px`);
  style.setProperty("--browser-side-padding", `${settings.browserSidePadding}px`);
  style.setProperty("--browser-top-padding", `${settings.browserTopPadding}px`);
  style.setProperty("--browser-bottom-padding", `${settings.browserBottomPadding}px`);
}
