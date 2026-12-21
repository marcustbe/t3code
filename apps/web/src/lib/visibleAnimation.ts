interface ObservedAnimation {
  element: HTMLElement | SVGElement;
  intersecting: boolean;
}

const animations = new Map<Element, ObservedAnimation>();
let observer: IntersectionObserver | null = null;
let reducedMotion: MediaQueryList | null = null;

function updateAnimation(animation: ObservedAnimation) {
  const running =
    animation.intersecting && document.visibilityState === "visible" && !reducedMotion?.matches;
  animation.element.style.setProperty("--visible-animation-state", running ? "running" : "paused");
  animation.element.style.setProperty(
    "--visible-animation-will-change",
    running ? "transform" : "auto",
  );
  if (running) syncActivityShimmer(animation.element);
}

/**
 * Puts every activity shimmer on one clock, so they sweep together however late each mounted or
 * however long it sat paused off screen. With a fixed travel (`--live-activity-focus-travel`, px)
 * each is also shifted by its own left edge, so the band sits at the same x in every row and
 * floods down the sidebar as one line.
 */
function syncActivityShimmer(element: HTMLElement | SVGElement) {
  const now = document.timeline?.currentTime;
  if (typeof now !== "number" || typeof element.getAnimations !== "function") return;
  for (const animation of element.getAnimations({ subtree: true })) {
    if (!("animationName" in animation)) continue;
    if (!String(animation.animationName).startsWith("live-activity-focus")) continue;
    const target = (animation.effect as KeyframeEffect | null)?.target;
    const duration = Number(animation.effect?.getComputedTiming().duration);
    if (!target || !(duration > 0)) continue;
    const overlay = target.closest(".live-activity-focus") ?? target;
    const travel = Number.parseFloat(
      getComputedStyle(overlay).getPropertyValue("--live-activity-focus-travel"),
    );
    const left = overlay.parentElement?.getBoundingClientRect().left ?? 0;
    const offset = travel > 0 ? (left / travel) * duration : 0;
    animation.currentTime = (((now - offset) % duration) + duration) % duration;
  }
}

function updateAnimations() {
  for (const animation of animations.values()) updateAnimation(animation);
}

export function observeVisibleAnimation(element: HTMLElement | SVGElement | null) {
  if (element === null) return;
  element.style.setProperty("--visible-animation-state", "paused");
  element.style.setProperty("--visible-animation-will-change", "auto");
  if (typeof IntersectionObserver === "undefined") return;

  if (observer === null) {
    reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion.addEventListener("change", updateAnimations);
    document.addEventListener("visibilitychange", updateAnimations);
    observer = new IntersectionObserver((entries, source) => {
      if (source !== observer) return;
      for (const entry of entries) {
        const animation = animations.get(entry.target);
        if (!animation) continue;
        animation.intersecting = entry.isIntersecting;
        updateAnimation(animation);
      }
    });
  }

  const animation = { element, intersecting: false };
  animations.set(element, animation);
  observer.observe(element);

  return () => {
    if (animations.get(element) !== animation) return;
    animations.delete(element);
    observer?.unobserve(element);
    element.style.setProperty("--visible-animation-state", "paused");
    element.style.setProperty("--visible-animation-will-change", "auto");
    if (animations.size === 0) {
      observer?.disconnect();
      observer = null;
      reducedMotion?.removeEventListener("change", updateAnimations);
      reducedMotion = null;
      document.removeEventListener("visibilitychange", updateAnimations);
    }
  };
}
