const motionTiming = { duration: 150, easing: "ease-out" };
const rowTravel = (height: number) => Math.min(height, 40);
// Fades clone removed rows and animate clones and entries; intervening layout reads force reflows.
const MAX_FADED_ROWS_PER_UPDATE = 40;

type RowPosition = {
  top: number;
  left: number;
  width: number;
  height: number;
  section: string | undefined;
};
type MotionTiming = { duration: number; easing: string };
/** A value that changes linearly with eased progress: [at 0, at 1]. */
type Linear = readonly [number, number];

// Folding a shelf (Done, Working, Snoozed, Settled): its rows stay put, fade and lift 4px while
// the next row's edge slides up over them and clips them, so they tuck into the header and the
// sections below follow in lockstep. Longer folds get a little more time so they never whip by.
const REVEAL_LIFT = 4;
const revealTiming = (distance: number): MotionTiming => ({
  duration: Math.round(Math.min(300, 180 + Math.max(0, distance) * 0.1)),
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
});
const lerp = ([from, to]: Linear, at: number) => from + (to - from) * at;

/**
 * Keyframes for a row clipped at a moving edge. The effect's easing maps time to progress and
 * keyframe offsets sit in progress, so these are exact: everything here is linear in progress,
 * and the clip's only kinks (fully hidden, fully shown) get their own keyframes.
 */
function revealFrames(height: number, space: Linear, travel: Linear, opacity: Linear) {
  const offsets = new Set([0, 1]);
  if (space[0] !== space[1]) {
    for (const bound of [0, height]) {
      const at = (bound - space[0]) / (space[1] - space[0]);
      if (at > 0 && at < 1) offsets.add(at);
    }
  }
  return [...offsets]
    .toSorted((a, b) => a - b)
    .map((at) => {
      const visible = Math.min(height, Math.max(0, lerp(space, at)));
      return {
        offset: at,
        opacity: lerp(opacity, at),
        transform: `translateY(${lerp(travel, at)}px)`,
        // Wider than the row so hover and focus rings that spill sideways aren't cut.
        clipPath: `inset(0px -16px ${height - visible}px -16px)`,
      };
    });
}

// Starting or finishing a run can carry a row across the whole list, so it fades out at its old
// place and in at its new one instead of sliding.
const crossesWorking = (from: RowPosition, to: RowPosition) =>
  from.section !== to.section && (from.section === "working" || to.section === "working");

function progress(animation: Animation) {
  return animation.playState === "finished"
    ? 1
    : (animation.effect?.getComputedTiming().progress ?? 0);
}

/** Position the list so all direct children's offsetTop share an origin. */
export function createSidebarListMotion(parent: HTMLUListElement) {
  let positions: Map<HTMLElement, RowPosition> | null = null;
  let disposed = false;
  const reducedMotion = parent.ownerDocument.defaultView?.matchMedia(
    "(prefers-reduced-motion: reduce)",
  );
  const running = new Map<HTMLElement, { animation: Animation; offset: number }>();
  const entering = new Map<HTMLElement, { animation: Animation; travel: number }>();
  const exiting = new Map<HTMLElement, Animation>();
  let released: { tops: Map<HTMLElement, number>; scrollTop: number } | null = null;
  const scroller = parent.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
  const originalPaddingBottom = parent.style.paddingBottom;
  let releasePadding = 0;
  let scrollTop = scroller?.scrollTop ?? 0;
  const setReleasePadding = (padding: number) => {
    releasePadding = padding;
    parent.style.paddingBottom = padding > 0 ? `${padding}px` : originalPaddingBottom;
  };
  const trimReleasePadding = () => {
    if (!scroller || releasePadding === 0) return;
    const top = scroller.scrollTop;
    const kept = releasePadding - (scroller.scrollHeight - scroller.clientHeight - top);
    // A short list fills the viewport, so padding shrinks its free space before it adds scroll
    // range and leaves no spare to measure. Keep it only while the position still needs it.
    setReleasePadding(0);
    if (top > scroller.scrollHeight - scroller.clientHeight) {
      setReleasePadding(kept);
      scroller.scrollTop = top;
    }
  };
  const trackScroll = () => {
    const nextTop = scroller?.scrollTop ?? 0;
    if (nextTop < scrollTop) trimReleasePadding();
    scrollTop = nextTop;
  };
  scroller?.addEventListener("scroll", trackScroll, { passive: true });

  const remainingOffset = (node: HTMLElement) => {
    const current = running.get(node);
    const run = current ? current.offset * (1 - progress(current.animation)) : 0;
    const entry = entering.get(node);
    const enter = entry ? entry.travel * (1 - progress(entry.animation)) : 0;
    return run + enter;
  };
  const clearFades = () => {
    for (const entry of entering.values()) entry.animation.cancel();
    for (const animation of exiting.values()) animation.cancel();
    for (const node of exiting.keys()) node.remove();
    entering.clear();
    exiting.clear();
  };
  const placeClone = (node: HTMLElement, position: RowPosition, top: number) => {
    const clone = node.cloneNode(true) as HTMLElement;
    for (const element of [clone, ...clone.querySelectorAll("*")]) {
      for (const attribute of Array.from(element.attributes)) {
        if (
          (attribute.name === "id" && element.namespaceURI !== "http://www.w3.org/2000/svg") ||
          attribute.name === "data-thread-item" ||
          attribute.name === "data-thread-selection-safe" ||
          attribute.name === "data-testid"
        ) {
          element.removeAttribute(attribute.name);
        }
      }
    }
    clone.setAttribute("aria-hidden", "true");
    clone.inert = true;
    Object.assign(clone.style, {
      position: "absolute",
      top: `${top}px`,
      left: `${position.left}px`,
      width: `${position.width}px`,
      height: `${position.height}px`,
      margin: "0",
      boxSizing: "border-box",
      contentVisibility: "visible",
      transform: "none",
      transition: "none",
      pointerEvents: "none",
    });
    parent.append(clone);
    return clone;
  };
  const entryOpacity = (node: HTMLElement) => {
    const entry = entering.get(node);
    return entry ? progress(entry.animation) : 1;
  };
  const trackExit = (clone: HTMLElement, animation: Animation) => {
    exiting.set(clone, animation);
    animation.addEventListener(
      "finish",
      () => {
        clone.remove();
        exiting.delete(clone);
      },
      { once: true },
    );
  };
  const fadeOut = (node: HTMLElement, position: RowPosition, travel: number, shift: number) => {
    if (position.height === 0) return;
    const opacity = entryOpacity(node);
    const clone = placeClone(node, position, position.top + remainingOffset(node) + shift);
    trackExit(
      clone,
      clone.animate(
        [
          { opacity, transform: "translateY(0px)" },
          { opacity: 0, transform: `translateY(${travel}px)` },
        ],
        motionTiming,
      ),
    );
  };

  const cancel = (node: HTMLElement) => {
    running.get(node)?.animation.cancel();
    running.delete(node);
  };
  const suspend = () => {
    for (const node of running.keys()) cancel(node);
    clearFades();
    positions = null;
    released = null;
  };
  const move = (node: HTMLElement, offset: number, timing: MotionTiming = motionTiming) => {
    cancel(node);
    const entry = entering.get(node);
    if (entry) entry.travel = 0;
    if (offset === 0 && !entry) return;
    const animation = node.animate(
      [{ transform: `translateY(${offset}px)` }, { transform: "translateY(0px)" }],
      timing,
    );
    running.set(node, { animation, offset });
    animation.addEventListener(
      "finish",
      () => {
        if (running.get(node)?.animation === animation) running.delete(node);
      },
      { once: true },
    );
  };

  /** Clips removed and entering runs at the edge of the row after them; returns the shared timing. */
  const revealShelves = (
    next: Map<HTMLElement, RowPosition>,
    previous: Map<HTMLElement, RowPosition>,
    oldOrder: readonly HTMLElement[],
    nextOrder: readonly HTMLElement[],
    movedDelta: ReadonlyMap<HTMLElement, number>,
    shift: number,
  ): MotionTiming => {
    const deltaOf = (node: HTMLElement | undefined) =>
      node === undefined ? 0 : (movedDelta.get(node) ?? remainingOffset(node));
    const runsOf = (order: readonly HTMLElement[], inRun: (node: HTMLElement) => boolean) => {
      const runs: { nodes: HTMLElement[]; anchor?: HTMLElement; after?: HTMLElement }[] = [];
      for (let index = 0; index < order.length; index++) {
        if (!inRun(order[index]!)) continue;
        const start = index;
        while (index + 1 < order.length && inRun(order[index + 1]!)) index++;
        runs.push({
          nodes: order.slice(start, index + 1),
          ...(start > 0 ? { anchor: order[start - 1]! } : {}),
          ...(index + 1 < order.length ? { after: order[index + 1]! } : {}),
        });
      }
      return runs;
    };
    // Rows off screen need no clone or clip; the list's own coordinates frame the viewport.
    const listTop = parent.getBoundingClientRect().top;
    const view = scroller?.getBoundingClientRect();
    const onScreen = (top: number, bottom: number) =>
      view === undefined || (bottom > view.top - listTop && top < view.bottom - listTop);

    type Plan = { start: () => void; distance: number };
    const plans: Plan[] = [];
    for (const run of runsOf(oldOrder, (node) => !next.has(node))) {
      const rows = run.nodes
        .map((node) => {
          const position = previous.get(node)!;
          return { node, position, top: position.top + remainingOffset(node) + shift };
        })
        .filter((row) => row.position.height > 0);
      if (rows.length === 0) continue;
      const runTop = Math.min(...rows.map((row) => row.top));
      const runBottom = Math.max(...rows.map((row) => row.top + row.position.height));
      const anchorDelta = deltaOf(run.anchor);
      // The edge rides the row after the run, keeping the gap it had to the run's last row.
      const after = run.after === undefined ? undefined : next.get(run.after);
      const edge: Linear =
        after === undefined
          ? [runBottom, runTop - anchorDelta]
          : [runBottom, runBottom - (after.top + deltaOf(run.after)) + after.top];
      plans.push({
        distance: runBottom - runTop,
        start: () => {
          for (const { node, position, top } of rows) {
            const travel: Linear = [0, -anchorDelta - REVEAL_LIFT];
            if (!onScreen(Math.min(top, top + travel[1]), top + position.height)) continue;
            const opacity = entryOpacity(node);
            const clone = placeClone(node, position, top);
            trackExit(
              clone,
              clone.animate(
                revealFrames(
                  position.height,
                  [edge[0] - top - travel[0], edge[1] - top - travel[1]],
                  travel,
                  [opacity, 0],
                ),
                // Held at its last frame until "finish" removes it, so it never flashes back.
                { ...timing, fill: "forwards" },
              ),
            );
          }
        },
      });
    }
    for (const run of runsOf(nextOrder, (node) => !previous.has(node))) {
      const rows = run.nodes
        .map((node) => ({ node, position: next.get(node)! }))
        .filter((row) => row.position.height > 0);
      if (rows.length === 0) continue;
      const runTop = Math.min(...rows.map((row) => row.position.top));
      const runBottom = Math.max(...rows.map((row) => row.position.top + row.position.height));
      const anchorDelta = deltaOf(run.anchor);
      const after = run.after === undefined ? undefined : next.get(run.after);
      const edge: Linear =
        after === undefined
          ? [runTop + anchorDelta, runBottom]
          : [after.top + deltaOf(run.after) - (after.top - runBottom), runBottom];
      plans.push({
        distance: runBottom - runTop,
        start: () => {
          for (const { node, position } of rows) {
            const top = position.top;
            const travel: Linear = [anchorDelta - REVEAL_LIFT, 0];
            if (!onScreen(Math.min(top, top + travel[0]), top + position.height)) continue;
            const animation = node.animate(
              revealFrames(
                position.height,
                [edge[0] - top - travel[0], edge[1] - top - travel[1]],
                travel,
                [0, 1],
              ),
              timing,
            );
            entering.set(node, { animation, travel: travel[0] });
            animation.addEventListener(
              "finish",
              () => {
                if (entering.get(node)?.animation === animation) entering.delete(node);
              },
              { once: true },
            );
          }
        },
      });
    }
    const timing = revealTiming(Math.max(0, ...plans.map((plan) => plan.distance)));
    for (const plan of plans) plan.start();
    return timing;
  };

  return {
    /** `reveal` folds rows away into (and out of) the header above them: shelf toggles. */
    update(animate: boolean, options?: { reveal?: boolean }) {
      const reveal = options?.reveal === true;
      if (disposed) return;
      // A hidden list (the closed narrow sheet stays mounted) reports zero
      // offsets, which would make the first pass after it opens animate every row.
      if (parent.getClientRects().length === 0) {
        suspend();
        return;
      }
      if (released !== null && scroller !== null) {
        // Removing drag-only overflow can clamp the viewport. Keep only the space the release
        // position needs; scrolling back up removes it without moving any visible row.
        const missing = released.scrollTop - (scroller.scrollHeight - scroller.clientHeight);
        if (missing > 0) setReleasePadding(releasePadding + missing);
        scroller.scrollTop = released.scrollTop;
      }
      trimReleasePadding();
      const next = new Map(
        Array.from(parent.children)
          .filter((node): node is HTMLElement => node instanceof HTMLElement && !exiting.has(node))
          .map((node) => [
            node,
            {
              top: node.offsetTop,
              left: node.offsetLeft,
              width: node.offsetWidth,
              height: node.offsetHeight,
              section: node.dataset.sidebarSection,
            },
          ]),
      );
      // Rows that fade out and back in instead of moving.
      const crossed = new Set<HTMLElement>();
      let fadeCount = 0;
      if (positions !== null) {
        for (const [node, position] of positions) {
          const nextPosition = next.get(node);
          if (nextPosition !== undefined && crossesWorking(position, nextPosition)) {
            crossed.add(node);
          }
          if ((!nextPosition || crossed.has(node)) && position.height > 0) fadeCount++;
        }
        for (const [node, position] of next) {
          if ((!positions.has(node) || crossed.has(node)) && position.height > 0) fadeCount++;
        }
      }
      const kept = (node: HTMLElement) => next.has(node) && !crossed.has(node);
      const shouldAnimate =
        animate &&
        positions !== null &&
        !reducedMotion?.matches &&
        // A reveal clones and clips only the rows on screen, so long shelves stay cheap.
        (reveal || fadeCount <= MAX_FADED_ROWS_PER_UPDATE);
      // A removal near the bottom shrinks the list and the browser clamps scrollTop, moving
      // every row on screen; offsets include that shift so those rows slide instead of jump.
      let shift = 0;
      if (scroller !== null) {
        const max = scroller.scrollHeight - scroller.clientHeight;
        if (scrollTop > max && scroller.scrollTop >= max - 1)
          shift = scroller.scrollTop - scrollTop;
      }
      const movedDelta = new Map<HTMLElement, number>();
      const nextOrder = [...next.keys()];
      const oldOrder = positions === null ? [] : [...positions.keys()];
      const ridingDelta = (
        order: readonly HTMLElement[],
        index: number,
        retained: (node: HTMLElement) => boolean,
      ) => {
        for (let cursor = index - 1; cursor >= 0; cursor--) {
          const node = order[cursor]!;
          const delta = movedDelta.get(node);
          if (delta !== undefined) return delta;
          if (retained(node)) return remainingOffset(node);
        }
        return undefined;
      };
      let timing = motionTiming;
      if (!shouldAnimate) clearFades();
      else {
        for (const [node, position] of next) {
          const previousTop = crossed.has(node) ? undefined : positions!.get(node)?.top;
          if (previousTop === undefined || previousTop + shift === position.top) continue;
          movedDelta.set(node, previousTop + remainingOffset(node) - position.top + shift);
        }
        // Reveals clip their removed rows in revealShelves; rows crossing Working still fade.
        if (reveal) {
          timing = revealShelves(next, positions!, oldOrder, nextOrder, movedDelta, shift);
        }
        for (const [node, position] of positions!) {
          if (kept(node) || (reveal && !next.has(node))) continue;
          const delta = ridingDelta(oldOrder, oldOrder.indexOf(node), kept);
          fadeOut(node, position, delta === undefined ? rowTravel(position.height) : -delta, shift);
        }
        // The clones above read these animations, so they stop only now.
        for (const node of crossed) {
          cancel(node);
          entering.get(node)?.animation.cancel();
          entering.delete(node);
        }
      }
      for (const [node, entry] of entering) {
        if (!next.has(node)) {
          entry.animation.cancel();
          entering.delete(node);
        }
      }
      for (const node of running.keys()) {
        if (!shouldAnimate || !next.has(node)) cancel(node);
      }
      if (shouldAnimate) {
        for (const [index, node] of nextOrder.entries()) {
          const position = next.get(node)!;
          const previousTop = positions!.get(node)?.top;
          if (previousTop === undefined || crossed.has(node)) {
            // Reveals start their entering rows in revealShelves.
            if (position.height > 0 && (!reveal || crossed.has(node))) {
              const delta = ridingDelta(
                nextOrder,
                index,
                (n) => positions!.has(n) && !crossed.has(n),
              );
              const travel = delta === undefined ? -rowTravel(position.height) : delta;
              const animation = node.animate(
                [
                  { opacity: 0, transform: `translateY(${travel}px)` },
                  { opacity: 1, transform: "translateY(0px)" },
                ],
                motionTiming,
              );
              entering.set(node, { animation, travel });
              animation.addEventListener(
                "finish",
                () => {
                  if (entering.get(node)?.animation === animation) entering.delete(node);
                },
                { once: true },
              );
            }
            continue;
          }
          const delta = movedDelta.get(node);
          // Computed progress includes easing; carry forward only our translation, never dnd-kit's
          // transforms.
          if (delta !== undefined) move(node, delta, timing);
        }
      }
      if (released !== null) {
        if (!reducedMotion?.matches) {
          for (const [node, position] of next) {
            const top = released.tops.get(node);
            if (top !== undefined) move(node, top - position.top);
          }
        }
        released = null;
      }
      positions = next;
      if (scroller !== null) scrollTop = scroller.scrollTop;
    },
    release(labelHeight: number) {
      suspend();
      const offset = Math.min(labelHeight, scroller?.scrollTop ?? 0);
      const origin = parent.getBoundingClientRect().top + offset;
      released = {
        tops: new Map(
          Array.from(parent.children)
            .filter(
              (node): node is HTMLElement => node instanceof HTMLElement && !exiting.has(node),
            )
            .map((node) => [node, node.getBoundingClientRect().top - origin]),
        ),
        scrollTop: (scroller?.scrollTop ?? 0) - offset,
      };
    },
    suspend,
    dispose() {
      suspend();
      scroller?.removeEventListener("scroll", trackScroll);
      parent.style.paddingBottom = originalPaddingBottom;
      disposed = true;
    },
  };
}
