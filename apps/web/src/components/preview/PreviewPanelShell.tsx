import { useGT } from "gt-react";
import {
  type CSSProperties,
  type FocusEvent,
  type MouseEventHandler,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type PreviewPanelInlineSize,
  usePreviewPanelInlineSize,
} from "~/hooks/usePreviewPanelInlineSize";
import { RESIZABLE_WIDTH_PROPERTY } from "~/hooks/useResizableWidth";

/** The collapsed left sidebar's width, which the inline panel takes on top of its own. */
const SIDEBAR_EXTRA_WIDTH_PROPERTY = "--panel-sidebar-extra-width";
import { canReturnFocusTo, workspaceAreaProps } from "../../lib/workspaceFocus";
import { cn } from "~/lib/utils";

import { PREVIEW_WHITE_SURFACE_CLASS } from "./previewConstants";
import { RightPanelResizeHandle } from "./RightPanelResizeHandle";
import { useSidebarGlass } from "../useSidebarGlass";

export type PreviewPanelMode = "inline" | "sheet" | "sidebar" | "embedded";

interface PreviewPanelShellProps {
  workspaceArea?: boolean;
  workspaceFocusKey?: string;
  workspaceLabel?: string;
  mode: PreviewPanelMode;
  maximized?: boolean;
  inlineSize?: PreviewPanelInlineSize;
  open?: boolean;
  /** Resolve the return target after unmount, when controls hidden by the panel are visible again. */
  restoreFocusOnUnmount?: (origin: HTMLElement | null) => HTMLElement | null;
  /** Use a distinct key per surface to keep remembered widths independent. */
  widthStorageKey?: string;
  defaultWidth?: number;
  onMouseDown?: MouseEventHandler<HTMLDivElement>;
  onMouseUp?: MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
}

export function PreviewPanelShell(props: PreviewPanelShellProps) {
  if (props.inlineSize) {
    return <PreviewPanelShellFrame {...props} inlineSize={props.inlineSize} />;
  }

  return <ResizablePreviewPanelShell {...props} />;
}

function ResizablePreviewPanelShell(props: PreviewPanelShellProps) {
  const inlineSize = usePreviewPanelInlineSize({
    enabled: props.mode === "inline" && !props.maximized,
    widthStorageKey: props.widthStorageKey,
    defaultWidth: props.defaultWidth,
  });
  return <PreviewPanelShellFrame {...props} inlineSize={inlineSize} />;
}

// Prefers the element focus entered the panel from, falling back to the panel toggle.
function returnFocus(host: HTMLElement, origin: HTMLElement | null) {
  const { ownerDocument } = host;
  // focus() is a no-op on a disabled origin, so activeElement says whether it took.
  if (origin?.isConnected && !host.contains(origin) && canReturnFocusTo(origin)) {
    origin.focus({ preventScroll: true });
    if (ownerDocument.activeElement === origin) return true;
  }
  const toggle = ownerDocument.querySelector<HTMLButtonElement>("[data-right-panel-toggle]");
  toggle?.focus();
  return toggle !== null && ownerDocument.activeElement === toggle;
}

// A pointer press on the toggle takes focus from the panel before its click closes it, and
// unmounting the panel moves the toggle, which drops that focus to the body.
function holdsPanelFocus(host: HTMLElement, pressedToggle: HTMLElement | null) {
  const { activeElement, body } = host.ownerDocument;
  return (
    host.contains(activeElement) ||
    (pressedToggle !== null && (activeElement === pressedToggle || activeElement === body))
  );
}

function PreviewPanelShellFrame(
  props: PreviewPanelShellProps & { inlineSize: PreviewPanelInlineSize },
) {
  const gt = useGT();
  const panelArea = workspaceAreaProps("panel", 4, props.workspaceLabel ?? gt`Workspace panel`);
  const isInline = props.mode === "inline";
  const collapsible = isInline && props.open !== undefined;
  const restoreFocusOnUnmount = props.restoreFocusOnUnmount ?? collapsible;
  const open = props.open ?? true;
  const maximized = props.maximized ?? false;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const returnedFocus = useRef(false);
  const focusOrigin = useRef<HTMLElement | null>(null);
  const lastBlurred = useRef<EventTarget | null>(null);
  const pressedToggle = useRef<HTMLElement | null>(null);
  const { width, sidebarExtraWidth, handlers, observeRow } = props.inlineSize;
  // Width animates only for an open or close, or for the left sidebar collapsing or expanding
  // (the panel takes or gives back its room in step with the sidebar's slide). Any other width change disables
  // the transition in the same commit that changes the width, so the browser
  // never starts one; the next open or close re-enables it in its own commit,
  // so nothing waits for a paint.
  const [widthTransition, setWidthTransition] = useState(() => ({
    open,
    width,
    sidebarExtraWidth,
    maximized,
    enabled: true,
  }));
  if (
    widthTransition.open !== open ||
    widthTransition.width !== width ||
    widthTransition.sidebarExtraWidth !== sidebarExtraWidth ||
    widthTransition.maximized !== maximized
  ) {
    setWidthTransition({
      open,
      width,
      sidebarExtraWidth,
      maximized,
      enabled:
        widthTransition.open !== open ||
        (widthTransition.sidebarExtraWidth !== sidebarExtraWidth &&
          (widthTransition.sidebarExtraWidth === 0 || sidebarExtraWidth === 0)),
    });
  }
  const suppressWidthTransition = collapsible && !widthTransition.enabled;
  // The panel mounts open, and its content's first layout is heavy enough that a slide
  // starting in that frame showed up most of the way open. Paint the content at width 0
  // first, then slide.
  const [entering, setEntering] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds a freshly mounted panel at width 0 until its content has painted once, so the open slide starts after that frame
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !collapsible || !open) return;
    const animations = host.closest("[data-panel-animations]");
    if (animations?.getAttribute("data-panel-animations") !== "true") return;
    setEntering(true);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setEntering(false));
    });
    return () => cancelAnimationFrame(frame);
    // Mount only: later opens and closes animate from the current width.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, []);
  const panelGlass = useSidebarGlass("right");
  const attachHost = (host: HTMLDivElement) => {
    hostRef.current = host;
    const stopObservingRow = observeRow(host);
    const stopGlass = isInline ? panelGlass?.(host) : undefined;
    return () => {
      hostRef.current = null;
      stopObservingRow();
      stopGlass?.();
    };
  };
  // React focus events, unlike a listener added in attachHost, also see content that focuses
  // itself while mounting (a terminal does, from a ref that attaches before the host's).
  // Focus moving within the panel, portalled menus included, first blurs an element of it.
  const rememberFocusOrigin = (event: FocusEvent<HTMLDivElement>) => {
    const from = event.relatedTarget;
    if (from === null || from === lastBlurred.current) return;
    focusOrigin.current = from instanceof HTMLElement ? from : null;
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- on unmount, returns DOM focus to where it came from if removal dropped it on the body
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !restoreFocusOnUnmount) return;
    return () => {
      const heldFocus = holdsPanelFocus(host, pressedToggle.current);
      if (!heldFocus && !returnedFocus.current) return;
      const toggle = heldFocus ? pressedToggle.current : null;
      const origin = focusOrigin.current;
      // Unmount moves the toggle; restore focus at its committed location if removal sent focus to body.
      queueMicrotask(() => {
        const active = host.ownerDocument.activeElement;
        if (active === host.ownerDocument.body || (toggle !== null && active === toggle)) {
          returnFocus(
            host,
            typeof restoreFocusOnUnmount === "function" ? restoreFocusOnUnmount(origin) : origin,
          );
        }
      });
    };
  }, [restoreFocusOnUnmount, hostRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves focus out of the host and sets inert on it before a collapse paints
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const collapsed = collapsible && !open;
    if (!collapsed) returnedFocus.current = false;
    // Move focus before making its current owner inert, while the toggle is reachable.
    if (collapsed && holdsPanelFocus(host, pressedToggle.current)) {
      returnedFocus.current = returnFocus(host, focusOrigin.current);
    }
    // An origin and a press belong to one open; the next one records its own.
    if (collapsed) {
      focusOrigin.current = null;
      pressedToggle.current = null;
    }
    host.toggleAttribute("inert", collapsed);
  }, [collapsible, open, hostRef]);
  return (
    <div
      ref={attachHost}
      onFocus={rememberFocusOrigin}
      onBlur={(event) => {
        lastBlurred.current = event.target;
        const to = event.relatedTarget;
        // :active is set by the press itself, so keyboard focus on the toggle keeps it.
        pressedToggle.current =
          to instanceof HTMLElement && to.matches("[data-right-panel-toggle]:active") ? to : null;
      }}
      {...(props.workspaceArea ? panelArea : {})}
      data-workspace-focus-key={props.workspaceFocusKey}
      data-workspace-unavailable={collapsible && !open ? "true" : undefined}
      onMouseDown={props.onMouseDown}
      onMouseUp={props.onMouseUp}
      className={cn(
        "relative flex h-full min-h-0 min-w-0 max-w-full flex-col self-stretch bg-background",
        PREVIEW_WHITE_SURFACE_CLASS,
        isInline
          ? maximized
            ? // Maximizing meets the sidebar border or window edge; omit the duplicate border.
              "flex-1"
            : // Over the panel's sidebar grey the chat's line reads heavy; the sidebar's lighter one matches.
              "shrink-0 border-l-(length:--separator-width) border-sidebar-separator"
          : "w-full",
        collapsible &&
          "[[data-panel-animations=true]_&]:transition-[width] [[data-panel-animations=true]_&]:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:ease-(--sidebar-ease)",
        collapsible && !open && "pointer-events-none",
      )}
      style={
        isInline
          ? ({
              [RESIZABLE_WIDTH_PROPERTY]: `${width}px`,
              [SIDEBAR_EXTRA_WIDTH_PROPERTY]: `${sidebarExtraWidth}px`,
              width: maximized
                ? "100%"
                : collapsible && (!open || entering)
                  ? "0px"
                  : `calc(var(${RESIZABLE_WIDTH_PROPERTY}) + var(${SIDEBAR_EXTRA_WIDTH_PROPERTY}))`,
              transitionDuration: suppressWidthTransition || entering ? "0ms" : undefined,
            } as CSSProperties)
          : undefined
      }
      data-preview-panel-mode={props.mode}
      data-preview-panel-maximized={maximized ? "true" : "false"}
    >
      {isInline && !maximized ? <RightPanelResizeHandle handlers={handlers} /> : null}
      {/* Content stays pinned to the right edge, so closing uncovers the chat
          instead of sliding the tab bar under the title bar controls. The width
          is passed through explicitly because the property does not inherit. */}
      <div
        className={cn(
          "h-full min-h-0 w-full",
          collapsible && "overflow-clip",
          collapsible &&
            !maximized &&
            "flex justify-end [--resizable-width:inherit]",
        )}
      >
        <div
          className={cn(
            "flex h-full min-h-0 min-w-0 flex-col",
            collapsible &&
              !maximized &&
              "shrink-0 [--resizable-width:inherit]",
          )}
          style={
            collapsible && !maximized
              ? // The left border is the separator width (2/3px), not 1px: a 1px allowance left a
                // sliver of panel tint between the line and the content that read as a second line.
                {
                  width: `calc(var(${RESIZABLE_WIDTH_PROPERTY}) + var(${SIDEBAR_EXTRA_WIDTH_PROPERTY}) - var(--separator-width))`,
                }
              : undefined
          }
        >
          {props.children}
        </div>
      </div>
    </div>
  );
}
