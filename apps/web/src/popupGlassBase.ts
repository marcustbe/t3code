// Chromium draws a backdrop blur over the original pixels, so where the translucent window's page
// is transparent (the sidebar) sharp text shows through a glass popup. While one is open, paint a
// solid base in its shape on the page background (under every surface) so there is something to blur.

const GLASS_SELECTOR = ".popup-glass, .dropdown-glass, .dialog-glass";

let enabled = false;
let observer: MutationObserver | null = null;
let frame = 0;
let lastValue = "";
/** Frames in a row the base hasn't changed; the loop stops once it has settled. */
let stillFrames = 0;
const SETTLED_FRAMES = 3;

function baseColor(): string {
  const container = document.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
  const tint = container
    ? getComputedStyle(container).getPropertyValue("--translucent-sidebar-tint").trim()
    : "";
  return tint || getComputedStyle(document.documentElement).getPropertyValue("--popover").trim();
}

function baseImage(radius: number, color: string, opacity: number): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg'><rect width='100%' height='100%' rx='${radius}' fill='${color}' fill-opacity='${opacity}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function measure(): void {
  frame = 0;
  const body = document.body;
  const popups = Array.from(document.querySelectorAll<HTMLElement>(GLASS_SELECTOR));
  const images: string[] = [];
  const positions: string[] = [];
  const sizes: string[] = [];
  let color = "";
  for (const popup of popups) {
    if (popup.hasAttribute("data-ending-style") || popup.hasAttribute("data-closed")) continue;
    const rect = popup.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const style = getComputedStyle(popup);
    const opacity = Number.parseFloat(style.opacity);
    if (!(opacity > 0)) continue;
    color ||= baseColor();
    const radius = Number.parseFloat(style.borderTopLeftRadius) || 0;
    images.push(baseImage(radius, color, Math.round(opacity * 100) / 100));
    positions.push(`${rect.left}px ${rect.top}px`);
    sizes.push(`${rect.width}px ${rect.height}px`);
  }
  const value =
    images.length > 0 ? `${images.join(",")}|${positions.join(",")}|${sizes.join(",")}` : "";
  if (value === lastValue) stillFrames += 1;
  else stillFrames = 0;
  if (value !== lastValue) {
    lastValue = value;
    if (value) {
      body.style.setProperty("background-image", images.join(","));
      body.style.setProperty("background-position", positions.join(","));
      body.style.setProperty("background-size", sizes.join(","));
      body.style.setProperty("background-repeat", "no-repeat");
      body.style.setProperty("background-attachment", "fixed");
    } else {
      clearBase();
    }
  }
  // Popups scale, fade, resize and follow their anchor; no single observer reports all of that,
  // so frames run until it settles and the events below start them again.
  if (images.length > 0 && enabled && stillFrames < SETTLED_FRAMES) {
    frame = requestAnimationFrame(measure);
  }
}

function clearBase(): void {
  const style = document.body.style;
  for (const property of [
    "background-image",
    "background-position",
    "background-size",
    "background-repeat",
    "background-attachment",
  ]) {
    style.removeProperty(property);
  }
}

function schedule(): void {
  stillFrames = 0;
  if (frame === 0) frame = requestAnimationFrame(measure);
}

const RESTART_EVENTS = [
  "transitionrun",
  "transitionstart",
  "animationstart",
  "resize",
  "scroll",
] as const;

function listen(on: boolean): void {
  for (const type of RESTART_EVENTS) {
    if (on) window.addEventListener(type, schedule, { capture: true, passive: true });
    else window.removeEventListener(type, schedule, { capture: true });
  }
}

/** Turns the base on while the window is see-through, and off (cleared) otherwise. */
export function setPopupGlassBaseEnabled(next: boolean): void {
  if (next === enabled) return;
  enabled = next;
  if (next) {
    // Popups mount and unmount as portals on <body>, so its direct children are enough.
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true });
    listen(true);
    schedule();
    return;
  }
  observer?.disconnect();
  observer = null;
  listen(false);
  if (frame !== 0) cancelAnimationFrame(frame);
  frame = 0;
  lastValue = "";
  clearBase();
}
