/**
 * Message action icons land between device pixels (lane centring, text line heights), blurring
 * their lines. Snap each group to the grid; on 2x, half a device pixel more puts the 12px icons'
 * 1px lines on pixel rows.
 */

/** Where each group last sat (unsnapped) and the ratio it was snapped for. */
const snapped = new WeakMap<HTMLElement, { left: number; top: number; dpr: number }>();
const pending = new WeakSet<HTMLElement>();

/** Snaps a row's action groups once per frame, inside rAF so pointer moves never force layout. */
export function snapMessageActionsToPixels(row: HTMLElement): void {
  if (pending.has(row)) return;
  pending.add(row);
  requestAnimationFrame(() => {
    pending.delete(row);
    if (row.isConnected) snapRow(row);
  });
}

function snapRow(row: HTMLElement): void {
  const ratio = window.devicePixelRatio || 1;
  const half = ratio === 2 ? 0.5 : 0;
  const groups = row.querySelectorAll<HTMLElement>(
    "[data-message-actions], [data-message-version]",
  );
  // Read every position first (one layout), then write.
  const measured: Array<{ group: HTMLElement; left: number; top: number }> = [];
  for (const group of groups) {
    const { left, top } = group.getBoundingClientRect();
    const cached = snapped.get(group);
    // The rect already includes the current snap; undo it to compare unsnapped positions.
    const base = cached && cached.dpr === ratio ? offsetOf(group) : { x: 0, y: 0 };
    const rawLeft = left - base.x;
    const rawTop = top - base.y;
    if (cached && cached.dpr === ratio && cached.left === rawLeft && cached.top === rawTop) {
      continue;
    }
    measured.push({ group, left: rawLeft, top: rawTop });
  }
  for (const { group, left, top } of measured) {
    const dx = (Math.round(left * ratio) + half - left * ratio) / ratio;
    const dy = (Math.round(top * ratio) + half - top * ratio) / ratio;
    group.style.translate = dx !== 0 || dy !== 0 ? `${dx}px ${dy}px` : "";
    snapped.set(group, { left, top, dpr: ratio });
  }
}

function offsetOf(group: HTMLElement): { x: number; y: number } {
  const [x = "0", y = "0"] = group.style.translate.split(" ");
  return { x: Number.parseFloat(x) || 0, y: Number.parseFloat(y) || 0 };
}
