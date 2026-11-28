import { useSyncExternalStore } from "react";

export interface DocOutlineHeading {
  readonly text: string;
  readonly level: number;
}

export interface DocOutline {
  readonly docId: string;
  readonly headings: ReadonlyArray<DocOutlineHeading>;
  /** The heading the reader is in, or -1 above the first one. */
  readonly active: number;
  readonly scrollTo: (index: number) => void;
}

// One open page doc at a time feeds the Docs sidebar's outline.
let current: DocOutline | null = null;
const listeners = new Set<() => void>();

export function publishDocOutline(next: DocOutline | null): void {
  if (
    current !== null &&
    next !== null &&
    current.docId === next.docId &&
    current.active === next.active &&
    current.headings.length === next.headings.length &&
    current.headings.every(
      (heading, index) =>
        heading.text === next.headings[index]?.text &&
        heading.level === next.headings[index]?.level,
    )
  ) {
    current = next;
    return;
  }
  current = next;
  for (const listener of listeners) listener();
}

export function clearDocOutline(docId: string): void {
  if (current?.docId === docId) publishDocOutline(null);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useDocOutline(docId: string | null): DocOutline | null {
  const outline = useSyncExternalStore(subscribe, () => current);
  return outline !== null && outline.docId === docId ? outline : null;
}
