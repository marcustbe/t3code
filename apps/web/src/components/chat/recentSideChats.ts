import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { OrchestrationV2ThreadShell, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";

import { useClosedViewStore } from "~/closedViewStore";
import { environmentThreadShells } from "~/state/threads";

const RECENT_SIDE_CHAT_LIMIT = 12;
const NO_THREADS = Atom.make<ReadonlyArray<OrchestrationV2ThreadShell>>([]);

export interface RecentSideChat {
  readonly thread: OrchestrationV2ThreadShell;
  /** The thread it was started from, shown under its title. */
  readonly parentTitle: string | null;
}

/**
 * Side chats from every thread of `hostRef`'s environment, plus threads closed from its panel (an
 * agent's thread opened beside it), most recently active first. Mount only while a menu shows it:
 * it follows every thread's shell.
 */
export function useRecentSideChats(hostRef: ScopedThreadRef | null): ReadonlyArray<RecentSideChat> {
  const threads = useAtomValue(
    hostRef === null
      ? NO_THREADS
      : environmentThreadShells.environmentThreadsAtom(hostRef.environmentId),
  );
  const closedEntries = useClosedViewStore((state) => state.entries);
  if (hostRef === null) return [];
  const hostKey = scopedThreadKey(hostRef);
  const closedIds = new Set<ThreadId>();
  for (const entry of closedEntries) {
    if (entry.kind !== "panel-tab" || entry.surface.kind !== "thread") continue;
    if (scopedThreadKey(entry.threadRef) === hostKey) closedIds.add(entry.surface.threadId);
  }
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const));
  return threads
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        thread.id !== hostRef.threadId &&
        (thread.lineage.sideChat === true || closedIds.has(thread.id)),
    )
    .toSorted((a, b) => DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt))
    .slice(0, RECENT_SIDE_CHAT_LIMIT)
    .map((thread) => {
      const parentId = thread.lineage.sideChat === true ? thread.lineage.parentThreadId : null;
      return {
        thread,
        parentTitle: parentId === null ? null : (byId.get(parentId)?.title ?? null),
      };
    });
}
