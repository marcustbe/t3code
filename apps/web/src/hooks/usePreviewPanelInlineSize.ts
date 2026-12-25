import { useState } from "react";

import { type ResizableWidthHandlers, useResizableWidth } from "./useResizableWidth";
import { observeResize } from "../lib/observeResize";
import { useSidebarCollapsedOnDesktop } from "../components/ui/sidebar";

export interface PreviewPanelInlineSize {
  readonly width: number;
  /**
   * Added to `width` while the left sidebar is collapsed: the panel takes the room the
   * sidebar gave up, so the chat column keeps its width. Not part of the stored width.
   */
  readonly sidebarExtraWidth: number;
  readonly handlers: ResizableWidthHandlers;
  /** Ref-callback body for the panel host: measures the row the panel shares. */
  readonly observeRow: (host: HTMLElement) => () => void;
}

const PREVIEW_PANEL_WIDTH_STORAGE_KEY = "t3code:preview-panel-width";
// Narrow windows left the panel 320–352px to move in, which read as not resizable.
const PREVIEW_PANEL_MIN_WIDTH = 200;
const PREVIEW_PANEL_MAX_WIDTH_FRACTION = 0.7;
/** Below this, the sibling chat column's composer overflows. */
const SIBLING_COLUMN_MIN_WIDTH = 300;
const PREVIEW_PANEL_DEFAULT_WIDTH = 540;

export function usePreviewPanelInlineSize(
  options: {
    readonly enabled?: boolean | undefined;
    readonly widthStorageKey?: string | undefined;
    readonly defaultWidth?: number | undefined;
    readonly container?: HTMLElement | null | undefined;
  } = {},
): PreviewPanelInlineSize {
  const enabled = options.enabled ?? true;
  const container = options.container;
  const [maxWidth, setMaxWidth] = useState(() =>
    getPreviewPanelMaxWidth(typeof window === "undefined" ? 1280 : window.innerWidth),
  );
  const sidebarCollapsed = useSidebarCollapsedOnDesktop();
  const [sidebarWidth, setSidebarWidth] = useState(0);
  const { width, handlers } = useResizableWidth({
    storageKey: options.widthStorageKey ?? PREVIEW_PANEL_WIDTH_STORAGE_KEY,
    defaultWidth: options.defaultWidth ?? PREVIEW_PANEL_DEFAULT_WIDTH,
    minWidth: PREVIEW_PANEL_MIN_WIDTH,
    maxWidth,
    edge: "left",
    onDragStart: holdChatColumnLayout,
  });
  const observeRow = (host: HTMLElement) => {
    const row = container ?? (enabled ? host.parentElement : null) ?? null;
    // The panel's own window: a thread pop-out has its own width.
    const view = host.ownerDocument.defaultView ?? window;
    // Ref callbacks run before paint, so the width is clamped without an over-wide
    // flash on mount. Only the derived cap is stored: the row resizes every frame
    // of a sidebar drag, but an unchanged cap skips re-rendering the owner.
    const measure = () => {
      const sidebar = measureLeftSidebar(row ?? host);
      setSidebarWidth(sidebar?.width ?? 0);
      // Bounds come from the row as it is with the sidebar open, so they hold still while the
      // sidebar slides (the row resizes every frame) and the collapsed sidebar's room goes on
      // top as `sidebarExtraWidth`.
      const rowWidth =
        row === null ? undefined : row.clientWidth + (sidebar ? sidebar.gap - sidebar.width : 0);
      setMaxWidth(getPreviewPanelMaxWidth(view.innerWidth, rowWidth));
    };
    measure();
    let frame = 0;
    const onResize = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    view.addEventListener("resize", onResize);
    const stopObserving = row ? observeResize(row, measure) : undefined;
    return () => {
      view.removeEventListener("resize", onResize);
      if (frame !== 0) window.cancelAnimationFrame(frame);
      stopObserving?.();
    };
  };
  return { width, sidebarExtraWidth: sidebarCollapsed ? sidebarWidth : 0, handlers, observeRow };
}

/** The left app sidebar's open width and the room its gap takes in the layout right now. */
function measureLeftSidebar(element: HTMLElement): { width: number; gap: number } | null {
  const wrapper = element.closest<HTMLElement>('[data-slot="sidebar-wrapper"]');
  const gap = wrapper?.querySelector<HTMLElement>(
    ':scope > [data-slot="sidebar"][data-side="left"][data-collapsible-mode="offcanvas"] > [data-slot="sidebar-gap"]',
  );
  if (!wrapper || !gap) return null;
  const width = Number.parseFloat(getComputedStyle(wrapper).getPropertyValue("--sidebar-width"));
  if (!Number.isFinite(width)) return null;
  return { width, gap: gap.getBoundingClientRect().width };
}

function getPreviewPanelMaxWidth(viewportWidth: number, containerWidth?: number): number {
  const fractionCap = Math.floor(viewportWidth * PREVIEW_PANEL_MAX_WIDTH_FRACTION);
  const containerCap =
    containerWidth === undefined ? Infinity : Math.floor(containerWidth) - SIBLING_COLUMN_MIN_WIDTH;
  // Keep max >= min; an inverted clamp would overwrite the saved width on drag end.
  return Math.max(PREVIEW_PANEL_MIN_WIDTH, Math.min(fractionCap, containerCap));
}

/**
 * A drag resizes the panel every frame. Reflowing the chat beside it each frame (every visible
 * row re-wraps and the list re-measures it) made the drag lag, so the chat's content keeps the
 * width it had when the drag started and lays out once on release; meanwhile its column clips
 * (`overflow-x-hidden`) or pads it. The header still follows, so its line stays unbroken.
 */
function holdChatColumnLayout(host: HTMLElement | null): () => void {
  const column = host?.parentElement?.querySelector<HTMLElement>(":scope > [data-chat-column]");
  if (!column) return () => undefined;
  const width = `${column.clientWidth}px`;
  const held = Array.from(column.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && !child.hasAttribute("data-chat-header"),
  );
  const previous = held.map((child) => child.style.width);
  for (const child of held) child.style.width = width;
  return () => {
    held.forEach((child, index) => {
      child.style.width = previous[index] ?? "";
    });
  };
}
