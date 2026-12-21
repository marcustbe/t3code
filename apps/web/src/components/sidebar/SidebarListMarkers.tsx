import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type CSSProperties, type ReactNode, useLayoutEffect } from "react";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { ActivityShimmerOverlay } from "../chat/TimelineRowParts";
import {
  animateSidebarLayoutChanges,
  sidebarMarkerId,
  type SidebarListMarker,
} from "../Sidebar.logic";
import { SIDEBAR_SORTABLE_DRAG_DISABLED } from "./SidebarThreadRow";

function SortableSidebarMarker(props: {
  marker: SidebarListMarker;
  className?: string;
  children?: ReactNode;
  revealOverflow?: boolean;
  "data-testid"?: string;
}) {
  const { node, setNodeRef, transform, transition } = useSortable({
    id: sidebarMarkerId(props.marker),
    disabled: SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the projected drop box inside the scroll viewport as drag transforms move it
  useLayoutEffect(() => {
    if (props.revealOverflow && transform?.y !== undefined) {
      node.current?.firstElementChild?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [node, props.revealOverflow, transform?.y]);
  return (
    <li
      ref={setNodeRef}
      data-thread-selection-safe
      data-testid={props["data-testid"]}
      className={cn("list-none", props.className)}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: props.marker.endsWith("-placeholder") ? "none" : transition,
        visibility: transform?.scaleY === 0 ? "hidden" : undefined,
      }}
    >
      {props.children}
    </li>
  );
}

export function SidebarSectionPlaceholder(props: {
  marker: "active-placeholder" | "settled-placeholder";
  label: string;
  showHint: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className="relative mx-0.5 -mb-px h-0"
      // Revealing on every drag scrolls the list out from under the pointer.
      revealOverflow={
        props.marker === "settled-placeholder" && props.showHint && props.isDropTarget
      }
    >
      {props.showHint ? (
        <div
          className={cn(
            "absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-md border border-dashed border-sidebar-foreground/25 text-xs text-sidebar-foreground/80",
            props.isDropTarget && "border-primary/40 bg-primary/5 text-primary",
          )}
        >
          {props.label}
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

/** A thin line under a shelf heading where a dragged chat will drop. */
export function SidebarDropLine(props: {
  marker: "waiting-placeholder";
  visible: boolean;
  /** The slot the drag opens for the row; the line sits at its foot. */
  slotHeight: number;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className="relative mx-0.5 -mb-px h-0"
      // At the list's bottom edge the line would sit just out of view.
      revealOverflow={props.visible}
    >
      {props.visible ? (
        <div
          aria-hidden
          className="absolute inset-x-2 top-(--sidebar-drop-line-top) h-px rounded-full bg-sidebar-foreground/40"
          style={{ "--sidebar-drop-line-top": `${props.slotHeight - 4}px` } as CSSProperties}
        />
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarDragBoundary(props: {
  marker: "pinned-header" | "pinned-divider";
  label: string;
  visible: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("pointer-events-none relative mx-0.5 -mb-px", props.visible ? "h-6" : "h-0")}
    >
      {props.visible ? (
        <div className="sidebar-drag-boundary-label absolute inset-x-2 top-1 flex h-4 items-center gap-2">
          <span
            className={cn(
              "shrink-0 text-xs font-medium",
              props.isDropTarget ? "text-primary" : "text-sidebar-foreground/80",
            )}
          >
            {props.label}
          </span>
          <span
            aria-hidden
            className={cn(
              "h-px flex-1",
              props.isDropTarget ? "bg-primary/50" : "bg-sidebar-foreground/25",
            )}
          />
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarSectionHeader(props: {
  marker: "waiting-header" | "working-header" | "snoozed-header" | "settled-header";
  label: string;
  /** A muted trailing count; null hides it. */
  count: number | null;
  className?: string;
  dragging?: boolean;
  isDropTarget?: boolean;
  toggle: { expanded: boolean; onToggle: () => void };
  /** Working, while something runs: the label shimmers like a regenerating title. */
  shimmer?: boolean;
}) {
  const shelf =
    props.marker === "waiting-header"
      ? "waiting"
      : props.marker === "working-header"
        ? "working"
        : props.marker === "snoozed-header"
          ? "snoozed"
          : "settled";
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      // Nudged half a pixel right (index.css) so its hover sits exactly under the chat rows'.
      // 12px above each shelf heading so Working / Snoozed / Settled read as their own groups;
      // mb-px plus the list's 1px gap puts its hover 2px above the first chat, like chat to chat.
      className={cn("relative mt-3 mb-px h-6.5", props.className)}
    >
      <CollapsibleSectionHeader
        data-sidebar-row={`shelf:${shelf}`}
        onClick={props.toggle.onToggle}
        expanded={props.toggle.expanded}
        chevronAfterLabel
        tone={props.isDropTarget ? "accent" : props.dragging ? "emphasized" : "muted"}
        data-testid={`sidebar-${shelf}-shelf-toggle`}
        // The count sits 4px from the chevron (the row's 8px gap less 4px).
        accessory={
          // Hidden counts still pass an (empty) accessory so the header draws no leader rule.
          props.count === null ? (
            <span />
          ) : (
            <span className="-me-1 font-normal tabular-nums">{props.count}</span>
          )
        }
      >
        {props.shimmer ? (
          <span ref={observeVisibleAnimation} className="relative text-sidebar-foreground/45">
            {props.label}
            <ActivityShimmerOverlay>{props.label}</ActivityShimmerOverlay>
          </span>
        ) : (
          props.label
        )}
      </CollapsibleSectionHeader>
    </SortableSidebarMarker>
  );
}
