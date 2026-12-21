import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { OrchestrationV2ThreadShell, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";

import { type ClosedViewEntry, useClosedViewStore } from "~/closedViewStore";
import { environmentThreadShells } from "~/state/threads";

const RECENT_SIDE_CHAT_LIMIT = 6;
const NO_SIDE_CHATS = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([]);
const NO_THREAD_INDEX = Atom.make<ReadonlyMap<ThreadId, OrchestrationV2ThreadShell>>(new Map());

/** Thread tabs closed from `hostRef`'s panel, newest close first. */
const closedThreadTabIds = (
  entries: ReadonlyArray<ClosedViewEntry>,
  hostRef: ScopedThreadRef,
): ThreadId[] => {
  const hostKey = scopedThreadKey(hostRef);
  const ids: ThreadId[] = [];
  for (const entry of entries) {
    if (entry.kind !== "panel-tab" || entry.surface.kind !== "thread") continue;
    if (scopedThreadKey(entry.threadRef) !== hostKey) continue;
    ids.push(entry.surface.threadId);
  }
  return ids;
};

/**
 * Whether the side chats menu has anything to list. Cheap enough to run while the menu is closed:
 * it reads neither the environment's thread index nor any thread shell.
 */
export function useHasRecentSideChats(hostRef: ScopedThreadRef | null): boolean {
  const sideChats = useAtomValue(
    hostRef === null ? NO_SIDE_CHATS : environmentThreadShells.sideChatsAtom(hostRef),
  );
  const hostKey = hostRef === null ? null : scopedThreadKey(hostRef);
  const closedThreadTab = useClosedViewStore(
    (state) =>
      hostKey !== null &&
      state.entries.some(
        (entry) =>
          entry.kind === "panel-tab" &&
          entry.surface.kind === "thread" &&
          scopedThreadKey(entry.threadRef) === hostKey,
      ),
  );
  return sideChats.length > 0 || closedThreadTab;
}

/**
 * The thread's side chats and the chats closed from its panel (an agent's thread opened beside it),
 * most recently active first. Mount only while a menu shows it: it follows every thread's shell.
 */
export function useRecentSideChats(
  hostRef: ScopedThreadRef | null,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  const sideChats = useAtomValue(
    hostRef === null ? NO_SIDE_CHATS : environmentThreadShells.sideChatsAtom(hostRef),
  );
  const index = useAtomValue(
    hostRef === null
      ? NO_THREAD_INDEX
      : environmentThreadShells.environmentThreadIndexAtom(hostRef.environmentId),
  );
  const closedEntries = useClosedViewStore((state) => state.entries);
  if (hostRef === null) return [];
  const byId = new Map<ThreadId, OrchestrationV2ThreadShell>();
  for (const id of [
    ...sideChats.map((sideChat) => sideChat.id),
    ...closedThreadTabIds(closedEntries, hostRef),
  ]) {
    const shell = index.get(id);
    if (shell === undefined || shell.archivedAt !== null || shell.id === hostRef.threadId) continue;
    byId.set(id, shell);
  }
  return [...byId.values()]
    .toSorted((a, b) => DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt))
    .slice(0, RECENT_SIDE_CHAT_LIMIT);
}
