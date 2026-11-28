import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";

import { useRightPanelStore } from "../../rightPanelStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { docsEnvironment } from "../../state/docs";
import { environmentSummaries } from "../../state/presentation";

// Request ids already handled, so a replayed last event never reopens a closed tab.
const handledOpenRequests = new Set<string>();

function watchEnvironmentDocOpens(environmentId: EnvironmentId): () => void {
  return appAtomRegistry.subscribe(docsEnvironment.events(environmentId), (result) => {
    if (!AsyncResult.isSuccess(result)) return;
    const event = result.value;
    if (event.type !== "open" || !event.threadId) return;
    if (handledOpenRequests.has(event.requestId)) return;
    handledOpenRequests.add(event.requestId);
    useRightPanelStore
      .getState()
      .openDoc(scopeThreadRef(environmentId, event.threadId), event.id, { automatic: true });
  });
}

/** Opens a doc beside its thread when an agent calls `docs_open`, in any connected environment. */
export function startAgentOpenedDocs(): () => void {
  const watched = new Map<EnvironmentId, () => void>();
  const stop = appAtomRegistry.subscribe(
    environmentSummaries.connectedEnvironmentIdsAtom,
    (environmentIds) => {
      for (const [environmentId, stopWatching] of watched) {
        if (environmentIds.includes(environmentId)) continue;
        stopWatching();
        watched.delete(environmentId);
      }
      for (const environmentId of environmentIds) {
        if (!watched.has(environmentId)) {
          watched.set(environmentId, watchEnvironmentDocOpens(environmentId));
        }
      }
    },
    { immediate: true },
  );
  return () => {
    stop();
    for (const stopWatching of watched.values()) stopWatching();
  };
}
