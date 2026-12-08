import {
  AuthPreviewOperateScope,
  type EnvironmentId,
  NEW_CHAT_IN_PROJECT_KEYBINDING_COMMANDS,
} from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { msg } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { isPreviewAvailableFor } from "../browser/previewRuntime";
import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { useComposerDraftStore } from "../composerDraftStore";
import { dispatchPreviewAction, type PreviewAction } from "../components/preview/previewActionBus";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { isBrowserSurfaceFocused } from "../lib/previewFocus";
import {
  createNewThreadHandler,
  readLastUsedProjectKey,
  resolveDefaultProjectRef,
} from "../hooks/useHandleNewThread";
import { createScratchProjectActions } from "../hooks/useScratchProject";
import { readSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { getClientSettings } from "../hooks/useSettings";
import {
  resolveRememberedNewChatProject,
  resolveThreadActionProjectRef,
  startNewThreadFromContext,
} from "../lib/chatThreadActions";
import { resolveNewChatInProjectTarget } from "../newChatInProject";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProjects, readThreadShell } from "../state/entities";
import { defaultProjectFallbackReadyAtom } from "../state/projects";
import { environmentPresentations } from "../state/presentation";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { readEnvironmentScope } from "../state/session";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import {
  type CommandHandler,
  type CommandHandlers,
  registerCommands,
  registerMenuAction,
} from "./dispatcher";

const CHAT_ROUTE_ID = "/_chat";

/**
 * New-thread and preview commands, live while a chat route is showing and no
 * modal page (Settings, Usage) covers it. Everything is read at event time, so
 * the scope is registered once instead of re-registering on every store change.
 */
export function installChatRouteCommands(router: AnyRouter): () => void {
  const handleNewThread = createNewThreadHandler(router);
  const scratch = createScratchProjectActions({
    environments: () =>
      [...appAtomRegistry.get(environmentPresentations.presentationsAtom)].map(
        ([environmentId, presentation]) => ({ ...presentation, environmentId }),
      ),
    primaryEnvironmentId: () => appAtomRegistry.get(primaryEnvironmentIdAtom),
    registry: appAtomRegistry,
    handleNewThread,
  });

  const readRouteTarget = () => resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const readRouteThreadRef = () => {
    const target = readRouteTarget();
    return target?.kind === "server" ? target.threadRef : null;
  };
  const readRouteEnvironmentId = () => {
    const target = readRouteTarget();
    if (!target) return null;
    return target.kind === "server"
      ? target.threadRef.environmentId
      : (useComposerDraftStore.getState().getDraftSession(target.draftId)?.environmentId ?? null);
  };
  const readPreviewOpen = () => {
    const threadRef = readRouteThreadRef();
    // Store-only on purpose: the URL-aware arbitration lives in ChatView's
    // preview toggle, which the action bus reaches.
    return threadRef
      ? selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, threadRef) === "preview"
      : false;
  };
  const readThreadContext = () => {
    const lastUsedProjectKey = readLastUsedProjectKey();
    const target = readRouteTarget();
    const drafts = useComposerDraftStore.getState();
    const activeThread = target?.kind === "server" ? readThreadShell(target.threadRef) : null;
    const activeDraftThread = target
      ? target.kind === "server"
        ? drafts.getDraftThread(target.threadRef)
        : drafts.getDraftSession(target.draftId)
      : null;
    return {
      activeDraftThread,
      activeThread: activeThread ?? undefined,
      defaultProjectRef: resolveDefaultProjectRef(
        readProjects(),
        useUiStateStore.getState().projectOrder,
        lastUsedProjectKey,
        appAtomRegistry.get(defaultProjectFallbackReadyAtom(lastUsedProjectKey)),
        selectProjectGroupingSettings(getClientSettings()),
      ),
      rememberedProjectRef: resolveRememberedNewChatProject(readProjects()),
      handleNewThread,
    };
  };
  const canOperatePreview = (environmentId: EnvironmentId) =>
    readEnvironmentScope(environmentId, AuthPreviewOperateScope);

  const claim = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const startNewChat = () => {
    // With no current or open project, such as when every project is archived, pick one.
    void startNewThreadFromContext(readThreadContext()).then((started) => {
      if (!started) openCommandPalette({ open: "new-thread-in" });
    });
  };
  const startNewLocal: CommandHandler = (event) => {
    claim(event);
    startNewChat();
  };

  // A number with no project behind it stays unclaimed.
  const newChatInProjectCommands: CommandHandlers = Object.fromEntries(
    NEW_CHAT_IN_PROJECT_KEYBINDING_COMMANDS.map((command, index): [string, CommandHandler] => [
      command,
      (event) => {
        const projectRef = resolveNewChatInProjectTarget({
          groups: readSidebarProjectGroups(),
          index,
          preferredProjectRef: resolveThreadActionProjectRef(readThreadContext()),
        });
        if (projectRef === null) return false;
        claim(event);
        void handleNewThread(projectRef);
      },
    ]),
  );

  const previewCommand =
    (action: PreviewAction): CommandHandler =>
    (event) => {
      claim(event);
      const environmentId = readRouteEnvironmentId();
      if (environmentId && canOperatePreview(environmentId)) dispatchPreviewAction(action);
    };
  // Unclaimed, zoom keys reach the desktop menu accelerators or the browser's own zoom.
  const zoomCommand =
    (action: PreviewAction): CommandHandler =>
    (event) => {
      if (!isBrowserSurfaceFocused()) return false;
      previewCommand(action)(event);
    };

  // ⌘T / New Chat works anywhere in the app, Settings and Usage included (Marcus's ask).
  const isOnChatRoute = () => router.state.matches.some((match) => match.routeId === CHAT_ROUTE_ID);
  const unregisterNewChat = registerCommands(
    { "chat.new": startNewLocal, ...newChatInProjectCommands },
    {
      when: (event) =>
        isOnChatRoute() &&
        !isCommandPaletteOpen() &&
        !(event.target instanceof Element && event.target.closest("[data-keybinding-capture]")),
    },
  );

  const unregisterRouteCommands = registerCommands(
    {
      "chat.newLocal": startNewLocal,
      "chat.newWithoutProject": (event) => {
        const { activeThread, activeDraftThread } = readThreadContext();
        const environmentId = scratch.scratchEnvironmentId(
          activeThread?.environmentId ?? activeDraftThread?.environmentId ?? null,
        );
        if (environmentId === null) return;
        claim(event);
        void scratch.startScratchThread(environmentId);
      },
      "preview.toggle": (event) => {
        claim(event);
        const threadRef = readRouteThreadRef();
        if (!threadRef || (!canOperatePreview(threadRef.environmentId) && !readPreviewOpen())) {
          return;
        }
        if (!isPreviewAvailableFor(threadRef.environmentId)) {
          toastManager.add(
            stackedThreadToast({
              type: "info",
              title: m(msg("Preview is desktop-only")),
              description: m(msg("Open Ghost in the desktop app to use the in-app preview.")),
            }),
          );
          return;
        }
        dispatchPreviewAction("toggle-panel");
      },
      "preview.refresh": previewCommand("refresh"),
      "preview.focusUrl": previewCommand("focus-url"),
      "preview.zoomIn": zoomCommand("zoom-in"),
      "preview.zoomOut": zoomCommand("zoom-out"),
      "preview.resetZoom": zoomCommand("reset-zoom"),
      // Unclaimed, the browser's own find runs when no thread handles panel find.
      "preview.find": (event) => {
        const environmentId = readRouteEnvironmentId();
        if (!environmentId || !canOperatePreview(environmentId)) return false;
        claim(event);
        dispatchPreviewAction("find");
      },
    },
    {
      when: () =>
        isOnChatRoute() &&
        !router.state.matches.some((match) => isAppModalPage(match.pathname)) &&
        !isCommandPaletteOpen(),
      context: () => {
        const threadRef = readRouteThreadRef();
        return {
          terminalOpen: threadRef
            ? selectThreadTerminalUiState(
                useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
                threadRef,
              ).terminalOpen
            : false,
          previewOpen: readPreviewOpen(),
        };
      },
      onKeyDown: (event) => {
        if (event.key !== "Escape") return false;
        const selection = useThreadSelectionStore.getState();
        if (selection.selectedThreadKeys.size === 0) return false;
        event.preventDefault();
        selection.clearSelection();
      },
    },
  );
  // The in-app browser forwards ⌘T as a menu action (its page holds the keyboard).
  const unregisterNewChatMenu = registerMenuAction("chat.new", () => {
    if (isOnChatRoute() && !isCommandPaletteOpen()) startNewChat();
  });
  return () => {
    unregisterRouteCommands();
    unregisterNewChat();
    unregisterNewChatMenu();
  };
}
