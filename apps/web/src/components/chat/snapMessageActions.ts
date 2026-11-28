/**
 * Message action icons land between device pixels (lane centring, text line heights), blurring
 * their lines. Snap each group to the grid; on 2x, half a device pixel more puts the 12px icons'
 * 1px lines on pixel rows.
 */
export function snapMessageActionsToPixels(row: HTMLElement): void {
  const ratio = window.devicePixelRatio || 1;
  const half = ratio === 2 ? 0.5 : 0;
  for (const group of row.querySelectorAll<HTMLElement>(
    "[data-message-actions], [data-message-version]",
  )) {
    group.style.translate = "";
    const { left, top } = group.getBoundingClientRect();
    const dx = (Math.round(left * ratio) + half - left * ratio) / ratio;
    const dy = (Math.round(top * ratio) + half - top * ratio) / ratio;
    if (dx !== 0 || dy !== 0) group.style.translate = `${dx}px ${dy}px`;
  }
}
