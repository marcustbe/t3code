import type { RefCallback } from "react";

import { isElectron } from "../env";
import { useClientSettings } from "../hooks/useSettings";
import { observeResize } from "../lib/observeResize";
import { isMacPlatform } from "../lib/utils";

let colorContext: CanvasRenderingContext2D | null | undefined;

// Any CSS colour (the tint is often oklch) as 0xRRGGBB, through a 1px canvas.
function cssColorToRgb(color: string): number {
  colorContext ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!colorContext) return 0;
  colorContext.clearRect(0, 0, 1, 1);
  colorContext.fillStyle = color;
  colorContext.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = colorContext.getImageData(0, 0, 1, 1).data;
  return (red << 16) | (green << 8) | blue;
}

type GlassSide = "left" | "right";

const TINT_PROPERTIES: Record<GlassSide, readonly [string, string]> = {
  left: ["--translucent-sidebar-tint", "--sidebar"],
  right: ["--translucent-panel-tint", "--background"],
};

// The left sidebar reaches from the window's left edge, the right panel to its right edge.
function glassWidth(side: GlassSide, container: HTMLElement): number {
  const rect = container.getBoundingClientRect();
  if (side === "left") return Math.max(0, Math.round(rect.right));
  if (rect.width < 1) return 0;
  return Math.max(0, Math.round(window.innerWidth - rect.left));
}

const trackGlass = (side: GlassSide) => (container: HTMLElement | null) => {
  const setSidebarGlass = window.desktopBridge?.setSidebarGlass;
  if (!container || !setSidebarGlass) return;
  let lastWidth = -1;
  let lastColor = -1;
  let lastRatio = -1;
  let frame = 0;
  let sliding = 0;
  const send = () => {
    frame = 0;
    const width = glassWidth(side, container);
    const style = getComputedStyle(container);
    // The translucent window's tint, or the surface's own colour before that is set.
    const [tintProperty, surfaceProperty] = TINT_PROPERTIES[side];
    const tint =
      style.getPropertyValue(tintProperty).trim() || style.getPropertyValue(surfaceProperty).trim();
    const color = tint ? cssColorToRgb(tint) : 0;
    // Zoom keeps the CSS width but changes the points it covers, which the desktop app works out.
    const ratio = window.devicePixelRatio;
    if (width === lastWidth && color === lastColor && ratio === lastRatio) return;
    lastWidth = width;
    lastColor = color;
    lastRatio = ratio;
    void setSidebarGlass({ side, width, color });
  };
  const schedule = () => {
    if (frame === 0) frame = requestAnimationFrame(send);
  };
  // Collapsing slides the sidebar by `left`, which no observer reports: follow it each frame, only
  // while the slide runs.
  const followSlide = () => {
    send();
    frame = sliding > 0 ? requestAnimationFrame(followSlide) : 0;
  };
  const onTransitionStart = (event: TransitionEvent) => {
    if (event.target !== container) return;
    sliding += 1;
    if (frame === 0) frame = requestAnimationFrame(followSlide);
  };
  const onTransitionEnd = (event: TransitionEvent) => {
    if (event.target !== container) return;
    sliding = Math.max(0, sliding - 1);
    schedule();
  };
  const stopObservingResize = observeResize(container, send);
  // Theme and colour settings restyle the root.
  const rootObserver = new MutationObserver(schedule);
  rootObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style", "data-window-translucent"],
  });
  container.addEventListener("transitionrun", onTransitionStart);
  container.addEventListener("transitionend", onTransitionEnd);
  container.addEventListener("transitioncancel", onTransitionEnd);
  // Zoom changes the points the CSS width covers.
  window.addEventListener("resize", schedule);
  send();
  return () => {
    cancelAnimationFrame(frame);
    stopObservingResize();
    rootObserver.disconnect();
    container.removeEventListener("transitionrun", onTransitionStart);
    container.removeEventListener("transitionend", onTransitionEnd);
    container.removeEventListener("transitioncancel", onTransitionEnd);
    window.removeEventListener("resize", schedule);
    void setSidebarGlass({ side, width: 0, color: 0 });
  };
};

// Module-level so their identity never changes: a new ref callback would detach and re-attach.
const GLASS_TRACKERS: Record<
  GlassSide,
  (container: HTMLElement | null) => (() => void) | undefined
> = {
  left: trackGlass("left"),
  right: trackGlass("right"),
};

/**
 * Settings › Appearance › Window background = Apple sidebar (macOS desktop): a ref for the app's
 * left sidebar container or right panel that tells the desktop app how wide it shows and its
 * colour, so AppKit's sidebar glass sits exactly under it. Tied to the element, so a remounted one
 * is followed too.
 */
export function useSidebarGlass(side: GlassSide): RefCallback<HTMLElement> | undefined {
  const appleMaterial = useClientSettings((settings) => settings.windowMaterial === "apple");
  const enabled = appleMaterial && isElectron && isMacPlatform(navigator.platform);

  return enabled ? GLASS_TRACKERS[side] : undefined;
}
