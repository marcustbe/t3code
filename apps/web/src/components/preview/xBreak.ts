import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts";

import {
  activePreviewSessionsAtom,
  previewThreadRefsAtom,
  type ThreadPreviewState,
} from "~/previewStateStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { threadShellHasRunningRun } from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { environmentThreadShells } from "~/state/threads";

import { closePreviewSession } from "./closePreviewSession";

// Shells load after startup and runs hand over between turns; only a quiet spell counts as stopped.
const SETTLE_MS = 1_500;

const X_HOST = /(^|\.)(x|twitter)\.com$/i;

function isXUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return X_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function tabUrl(state: ThreadPreviewState, tabId: string): string | undefined {
  const desktop = state.desktopByTabId[tabId]?.navStatus;
  if (desktop && desktop._tag !== "Idle") return desktop.url;
  const server = state.sessions[tabId]?.navStatus;
  return server && server._tag !== "Idle" ? server.url : undefined;
}

function anyChatRunning(): boolean {
  return appAtomRegistry
    .get(environmentThreadShells.threadShellsAtom)
    .some(threadShellHasRunningRun);
}

function closeXTab(threadRef: ScopedThreadRef, state: ThreadPreviewState, tabId: string): void {
  useRightPanelStore.getState().closeSurfaces(threadRef, [`browser:${tabId}`]);
  void closePreviewSession({
    closePreview: (value) =>
      runAtomCommand(appAtomRegistry, previewEnvironment.close, value, {
        label: "X break close",
        reportFailure: false,
      }),
    snapshot: state.sessions[tabId] ?? null,
    tabId,
    threadRef,
  });
}

function closeXTabs(): void {
  const refs = appAtomRegistry.get(previewThreadRefsAtom);
  for (const [threadKey, state] of Object.entries(appAtomRegistry.get(activePreviewSessionsAtom))) {
    const threadRef = refs.get(threadKey);
    if (!threadRef) continue;
    for (const tabId of Object.keys(state.sessions)) {
      if (state.closingTabIds.has(tabId) || !isXUrl(tabUrl(state, tabId))) continue;
      closeXTab(threadRef, state, tabId);
    }
  }
}

/** Ghost: X (x.com) may stay open in Ghost's browser only while a chat is running. */
export function startXBreak(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    clearTimeout(timer);
    timer = undefined;
    if (anyChatRunning()) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!anyChatRunning()) closeXTabs();
    }, SETTLE_MS);
  };
  const stops = [
    appAtomRegistry.subscribe(environmentThreadShells.threadShellsAtom, check),
    appAtomRegistry.subscribe(activePreviewSessionsAtom, () => {
      if (timer === undefined) check();
    }),
  ];
  check();
  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}
