import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "../hooks/useLocalStorage";

/** How close (px) a dragged edge must come to a remembered width before it clicks onto it. */
export const SNAP_DISTANCE = 10;
/** Widths within one bucket count as the same resting place. */
const BUCKET = 12;
const HISTORY_LIMIT = 12;

const HistorySchema = Schema.Array(Schema.Finite);

const historyKey = (storageKey: string) => `${storageKey}:history`;

export function readWidthHistory(storageKey: string): number[] {
  try {
    return [...(getLocalStorageItem(historyKey(storageKey), HistorySchema) ?? [])];
  } catch {
    return [];
  }
}

export function rememberWidth(storageKey: string, width: number): void {
  try {
    const next = [...readWidthHistory(storageKey), Math.round(width)].slice(-HISTORY_LIMIT);
    setLocalStorageItem(historyKey(storageKey), next, HistorySchema);
  } catch {}
}

/** Where the edge is usually left: the most common resting width, the most recent on a tie. */
export function usualWidth(history: readonly number[]): number | null {
  if (history.length === 0) return null;
  const counts = new Map<number, { count: number; latest: number }>();
  for (const width of history) {
    const bucket = Math.round(width / BUCKET);
    const entry = counts.get(bucket);
    counts.set(bucket, { count: (entry?.count ?? 0) + 1, latest: width });
  }
  let best: { count: number; latest: number } | null = null;
  for (const width of [...history].reverse()) {
    const entry = counts.get(Math.round(width / BUCKET));
    if (entry && (best === null || entry.count > best.count)) best = entry;
  }
  return best?.latest ?? null;
}

export function snapWidth(width: number, points: readonly number[]): number {
  let snapped = width;
  let nearest = SNAP_DISTANCE + 1;
  for (const point of points) {
    const distance = Math.abs(width - point);
    if (distance <= SNAP_DISTANCE && distance < nearest) {
      snapped = point;
      nearest = distance;
    }
  }
  return snapped;
}
