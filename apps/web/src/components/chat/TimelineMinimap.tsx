import { resolveTimelineMinimapPreview, type TimelineMinimapItem } from "./timelineMinimapItems";
import { useRef, useState, type MouseEvent } from "react";
import { T, useGT } from "gt-react";
import {
  resolveTimelineMinimapHeightStyle,
  resolveTimelineMinimapIndexFromPointer,
  resolveTimelineMinimapMarkCount,
  resolveTimelineMinimapMarkIndex,
  resolveTimelineMinimapTopPercent,
  TIMELINE_MINIMAP_MIN_ITEMS,
} from "./MessagesTimeline.logic";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";

// A release outside the window can skip `mouseup`, so the next button-free
// `mousemove` also counts.
function onMouseButtonsReleased(onRelease: () => void): () => void {
  const check = (event: globalThis.MouseEvent) => {
    if (event.buttons !== 0) return;
    stop();
    onRelease();
  };
  const stop = () => {
    window.removeEventListener("mouseup", check);
    window.removeEventListener("mousemove", check);
  };
  window.addEventListener("mouseup", check);
  window.addEventListener("mousemove", check);
  return stop;
}

export function TimelineMinimap({
  hasPersistentGutter,
  hitStrip: { left: hitStripLeft, width: hitStripWidth },
  currentIndex,
  items,
  stripMap,
  onWheel,
  onSelect,
}: {
  hasPersistentGutter: boolean;
  hitStrip: { left: number; width: number };
  currentIndex: number | null;
  items: ReadonlyArray<TimelineMinimapItem>;
  stripMap: Map<string, HTMLSpanElement>;
  onWheel: (event: WheelEvent) => void;
  onSelect: (item: TimelineMinimapItem) => void;
}) {
  const gt = useGT();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const wheelTargetRef = (node: HTMLDivElement | null) => {
    if (!node) return;
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  };

  const [railHeight, setRailHeight] = useState(0);
  const railRef = (node: HTMLDivElement | null) => {
    if (!node) return;
    setRailHeight(node.getBoundingClientRect().height);
    return observeResize(node, ([entry]) => {
      if (entry) setRailHeight(entry.contentRect.height);
    });
  };

  const pressedOnStripRef = useRef(false);
  const [passThrough, setPassThrough] = useState(false);

  const resolvedActiveIndex =
    activeIndex !== null && activeIndex < items.length ? activeIndex : null;
  const activeItem = resolveTimelineMinimapPreview(
    resolvedActiveIndex === null ? null : (items[resolvedActiveIndex] ?? null),
  );
  const activeTopPercent =
    resolvedActiveIndex === null
      ? 0
      : resolveTimelineMinimapTopPercent(resolvedActiveIndex, items.length);
  const railPadding = `calc(0.5 * ${resolveTimelineMinimapHeightStyle(items.length)} / ${Math.max(1, items.length - 1)})`;
  const resolvedCurrentIndex =
    currentIndex !== null && currentIndex >= 0 && currentIndex < items.length ? currentIndex : null;

  // A rail too short for every item groups neighbours onto one strip; the pointer and
  // keyboard still resolve single items.
  const markCount = resolveTimelineMinimapMarkCount(items.length, railHeight);
  const marks: TimelineMinimapItem[][] = Array.from({ length: markCount }, () => []);
  for (const [index, item] of items.entries()) {
    marks[resolveTimelineMinimapMarkIndex(index, items.length, markCount)]?.push(item);
  }
  const activeMarkIndex =
    resolvedActiveIndex === null
      ? null
      : resolveTimelineMinimapMarkIndex(resolvedActiveIndex, items.length, markCount);

  const resolveActiveIndexFromPointer = (event: MouseEvent<HTMLElement>) => {
    // Measure the rail the strips sit on, not the button, which reaches half a gap past it.
    const rect = (event.currentTarget.parentElement ?? event.currentTarget).getBoundingClientRect();
    return resolveTimelineMinimapIndexFromPointer({
      itemCount: items.length,
      railTop: rect.top,
      railHeight: rect.height,
      pointerY: event.clientY,
    });
  };

  const updateActiveIndexFromPointer = (event: MouseEvent<HTMLElement>) => {
    const nextIndex = resolveActiveIndexFromPointer(event);
    setActiveIndex(nextIndex);
  };

  const moveActiveIndex = (delta: number) => {
    setActiveIndex((current) => {
      const base = current ?? resolvedCurrentIndex ?? 0;
      return Math.max(0, Math.min(items.length - 1, base + delta));
    });
  };

  // Without a gutter beside the chat (a narrow main area, both side panels open) it would sit on
  // the text, so it is left out until there is room again.
  if (items.length < TIMELINE_MINIMAP_MIN_ITEMS || !hasPersistentGutter) {
    return null;
  }

  return (
    <div
      className="group/minimap pointer-events-none absolute bottom-0 left-0 top-[calc(-1*var(--chat-header-height,0px))] z-40 w-18"
      data-testid="timeline-minimap"
      data-persistent-gutter={hasPersistentGutter ? "true" : "false"}
      ref={wheelTargetRef}
    >
      <div className="relative h-full w-full select-none">
        <div
          className={cn(
            // Centred with auto margins, not a translate: a transform would put the strips between
            // screen pixels and blur their edges.
            "absolute inset-y-0 my-auto",
            hitStripWidth > 0 && !passThrough ? "pointer-events-auto" : "pointer-events-none",
          )}
          ref={railRef}
          onMouseDown={() => {
            if (pressedOnStripRef.current) return;
            pressedOnStripRef.current = true;
            onMouseButtonsReleased(() => {
              pressedOnStripRef.current = false;
            });
          }}
          onMouseMove={(event) => {
            if (event.buttons === 0 || pressedOnStripRef.current || passThrough) return;
            setPassThrough(true);
            onMouseButtonsReleased(() => setPassThrough(false));
          }}
          style={{
            height: resolveTimelineMinimapHeightStyle(items.length),
            left: hitStripLeft,
            width: hitStripWidth,
          }}
        >
          <button
            aria-label={gt`Jump to message: ${{ text: activeItem?.userText ?? gt`User message` }}`}
            className="absolute left-0 w-full cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
            // The first and last strips sit on the rail's edges; half a gap past each edge
            // centres every strip in its own hover band.
            style={{ top: `calc(-1 * ${railPadding})`, bottom: `calc(-1 * ${railPadding})` }}
            onBlur={() => setActiveIndex(null)}
            onClick={(event) => {
              const nextIndex = resolveActiveIndexFromPointer(event);
              const selectedItem = nextIndex === null ? null : (items[nextIndex] ?? null);
              if (selectedItem) {
                onSelect(selectedItem);
              }
              event.currentTarget.blur();
            }}
            onFocus={() => setActiveIndex((current) => current ?? resolvedCurrentIndex ?? 0)}
            // Capture so Escape dismisses the preview before embedded side-chat bubble listeners.
            onKeyDownCapture={(event) => {
              if (event.key !== "Escape" || activeItem === null || event.defaultPrevented) return;
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              event.stopPropagation();
              setActiveIndex(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                moveActiveIndex(1);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                moveActiveIndex(-1);
              } else if (event.key === "Home") {
                event.preventDefault();
                setActiveIndex(0);
              } else if (event.key === "End") {
                event.preventDefault();
                setActiveIndex(items.length - 1);
              } else if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (activeItem) {
                  onSelect(activeItem);
                }
              }
            }}
            onMouseLeave={() => setActiveIndex(null)}
            onMouseMove={(event) => {
              if (event.buttons !== 0 && !pressedOnStripRef.current) return;
              updateActiveIndexFromPointer(event);
            }}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            <span
              className="pointer-events-none absolute inset-x-0 block"
              style={{ top: railPadding, bottom: railPadding }}
            >
              {marks.map((markItems, index) => {
                const top = `${resolveTimelineMinimapTopPercent(index, markCount)}%`;
                const activeDistance =
                  activeMarkIndex === null ? null : Math.abs(index - activeMarkIndex);
                return (
                  // In-view state flips a band of strips on every scroll tick, so it animates
                  // opacity only. The hover fisheye animates width rather than scale-x, which
                  // flattened the round ends; it only runs while hovering.
                  // No transforms: the strips stay on whole screen pixels, so every one is equally thick.
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute left-0 h-[var(--minimap-strip-height,1.5px)] rounded-full transition-[width] duration-150 after:absolute after:inset-0 after:rounded-full after:bg-foreground/75 after:opacity-0 after:transition-opacity after:duration-150 data-[in-view=true]:after:opacity-100",
                      activeDistance === 0 ? "bg-foreground/90" : "bg-foreground/35",
                      activeDistance === 0
                        ? "w-6"
                        : activeDistance === 1
                          ? "w-4"
                          : activeDistance === 2
                            ? "w-2.5"
                            : "w-2",
                    )}
                    data-in-view="false"
                    data-minimap-strip
                    key={markItems[0]?.id ?? index}
                    ref={(node) => {
                      if (!node) return;
                      for (const item of markItems) stripMap.set(item.id, node);
                      return () => {
                        for (const item of markItems) {
                          if (stripMap.get(item.id) === node) stripMap.delete(item.id);
                        }
                      };
                    }}
                    style={{ top, marginTop: "calc(var(--minimap-strip-height, 1.5px) / -2)" }}
                  />
                );
              })}
              {activeItem ? (
                // Display-only: it overlaps the message column, and the strip keeps tracking
                // beneath it.
                <span
                  className="pointer-events-none absolute left-8 w-80 -translate-y-1/2"
                  style={{ top: `${activeTopPercent}%` }}
                >
                  <span className="popup-glass block rounded-xl p-3 text-left text-popover-foreground">
                    <span className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-sm font-medium leading-5">
                      {activeItem.userText ?? <T>User message</T>}
                    </span>
                    {activeItem.assistantText ? (
                      <span
                        className="mt-1 max-h-[3.75rem] overflow-hidden text-muted-foreground text-sm leading-5"
                        style={{
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: 3,
                        }}
                      >
                        {activeItem.assistantText}
                      </span>
                    ) : null}
                  </span>
                </span>
              ) : null}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
