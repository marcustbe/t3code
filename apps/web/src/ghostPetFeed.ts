import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { isShownUnderParent } from "@t3tools/client-runtime/state/threads";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentId, GhostPetChat, ThreadId } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import type { AtomRegistry } from "effect/reactivity";

import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  getClientSettings,
  subscribeClientSettings,
  updateClientSettings,
} from "./hooks/useSettings";
import { environmentSummaries } from "./state/presentation";
import { environmentShell } from "./state/shell";
import { environmentThreadShells } from "./state/threads";

const SEND_DELAY_MS = 500;

type DatedChat = GhostPetChat & { readonly updatedAt: number };

/**
 * Per raw thread object (replaced whenever the thread changes), the chat it last produced and the
 * subagent request it was produced with, so a streaming update re-derives only the changed thread.
 */
type ChatMemo = WeakMap<object, { readonly request: unknown; readonly chat: DatedChat | null }>;

/** The chats the Ghost pet shows, using the sidebar's own status rules. */
function collectChats(registry: AtomRegistry.AtomRegistry, memo: ChatMemo): GhostPetChat[] {
  const hidden = registry.get(environmentThreadShells.hiddenThreadKeysAtom);
  const delegatedUnderParent = registry.get(environmentThreadShells.delegatedUnderParentAtom);
  const chats: DatedChat[] = [];
  for (const environmentId of registry.get(environmentSummaries.environmentIdsAtom)) {
    const shell = registry.get(environmentShell.stateValueAtom(environmentId));
    if (shell.status !== "live" || Option.isNone(shell.snapshot)) continue;
    const requests = registry.get(
      environmentThreadShells.pendingSubagentRequestsAtom(environmentId),
    );
    for (const raw of shell.snapshot.value.threads) {
      if (raw.archivedAt !== null) continue;
      if (hidden.has(threadKey({ environmentId, threadId: raw.id }))) continue;
      if (
        isShownUnderParent({ environmentId, threadId: raw.id }, raw.lineage, delegatedUnderParent)
      ) {
        continue;
      }
      const request = requests.get(raw.id) ?? null;
      const cached = memo.get(raw);
      if (cached && cached.request === request) {
        if (cached.chat) chats.push(cached.chat);
        continue;
      }
      const thread = presentThreadShell(environmentId, raw, request);
      const status = resolveThreadListRowStatus(thread);
      const state: GhostPetChat["state"] | null =
        status === "approval" || status === "input" || status === "request"
          ? "needs"
          : status === "working" || status === "preparing" || status === "waiting"
            ? "working"
            : status === "failed" || status === "limited"
              ? "failed"
              : hasUnseenCompletion(thread)
                ? "done"
                : null;
      const chat: DatedChat | null =
        state === null
          ? null
          : {
              environmentId,
              threadId: thread.id,
              title: thread.title,
              state,
              updatedAt: DateTime.toEpochMillis(raw.updatedAt),
            };
      memo.set(raw, { request, chat });
      if (chat) chats.push(chat);
    }
  }
  return chats
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map(({ updatedAt: _updatedAt, ...chat }) => chat);
}

/** Feeds the desktop's floating Ghost pet and opens the chats it is clicked for. */
export function startGhostPetFeed(registry: AtomRegistry.AtomRegistry, router: AnyRouter) {
  const bridge = window.desktopBridge;
  if (!bridge?.setGhostPet || !bridge.onGhostPetCommand) return () => {};
  const setGhostPet = bridge.setGhostPet;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent: string | null = null;
  let memo: ChatMemo = new WeakMap();
  const send = () => {
    timer = undefined;
    const chats = getClientSettings().ghostPetEnabled ? collectChats(registry, memo) : null;
    const serialized = JSON.stringify(chats);
    if (serialized === sent) return;
    sent = serialized;
    void setGhostPet(chats === null ? null : { chats }).catch(() => {
      sent = null;
    });
  };
  const schedule = () => {
    timer ??= setTimeout(send, SEND_DELAY_MS);
  };

  // Thread and environment subscriptions exist only while the pet is on, so with it off a
  // streaming chat costs nothing here.
  const environmentSubscriptions = new Map<EnvironmentId, () => void>();
  let shellStops: Array<() => void> | null = null;
  const syncEnvironments = () => {
    const ids = new Set(registry.get(environmentSummaries.environmentIdsAtom));
    for (const [id, unsubscribe] of environmentSubscriptions) {
      if (ids.has(id)) continue;
      unsubscribe();
      environmentSubscriptions.delete(id);
    }
    for (const id of ids) {
      if (environmentSubscriptions.has(id)) continue;
      const stops = [
        registry.subscribe(environmentShell.stateValueAtom(id), schedule),
        registry.subscribe(environmentThreadShells.pendingSubagentRequestsAtom(id), schedule),
      ];
      environmentSubscriptions.set(id, () => stops.forEach((stop) => stop()));
    }
    schedule();
  };

  const watchShells = (enabled: boolean) => {
    if (enabled && !shellStops) {
      shellStops = [
        registry.subscribe(environmentSummaries.environmentIdsAtom, syncEnvironments),
        registry.subscribe(environmentThreadShells.hiddenThreadKeysAtom, schedule),
        registry.subscribe(environmentThreadShells.delegatedUnderParentAtom, schedule),
      ];
      syncEnvironments();
    } else if (!enabled && shellStops) {
      for (const stop of shellStops) stop();
      shellStops = null;
      for (const unsubscribe of environmentSubscriptions.values()) unsubscribe();
      environmentSubscriptions.clear();
      memo = new WeakMap();
    }
  };
  const onSettings = () => {
    watchShells(getClientSettings().ghostPetEnabled);
    schedule();
  };

  const stops = [
    subscribeClientSettings(onSettings),
    bridge.onGhostPetCommand((command) => {
      if (command.type === "hide") {
        void updateClientSettings({ ghostPetEnabled: false });
        return;
      }
      void router.navigate({
        to: "/$environmentId/$threadId",
        params: {
          environmentId: command.environmentId as EnvironmentId,
          threadId: command.threadId as ThreadId,
        },
      });
    }),
  ];
  onSettings();

  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
    watchShells(false);
  };
}
