import { useAtomValue } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { PanelLayoutControls } from "../components/chat/PanelLayoutControls";
import { DocPanel } from "../components/docs/DocPanel";
import { DocsPanelList } from "../components/docs/DocsPanelList";
import { RightPanelTabs } from "../components/RightPanelTabs";
import { ScheduledTasksSettings } from "../components/settings/ScheduledTasksSettings";
import { SettingsScopeProvider } from "../components/settings/SettingsScopeContext";
import type { SettingsScopeSearch } from "../components/settings/settingsScope";
import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { resolveShortcutCommand, shortcutLabelForCommand } from "../keybindings";
import { isTerminalFocused } from "../lib/terminalFocus";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { usePanelAnimationSettings, usePanelPresence } from "../panelAnimations";
import {
  ROUTINES_PANEL_REF,
  selectSelectedRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "../rightPanelStore";
import { usePrimaryEnvironmentId } from "../state/environments";
import { primaryServerKeybindingsAtom } from "../state/server";

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_RECORD = {} as const;
const EMPTY_MAP = new Map<string, string>();

function getShortcutContext() {
  return {
    terminalFocus: isTerminalFocused(),
    terminalOpen: false,
    previewFocus: false,
    previewOpen: false,
    modelPickerOpen: false,
    isWeb: !isElectron,
    isDesktop: isElectron,
  };
}

// Scheduled tasks as a page of their own, opened from the sidebar's Routines row. The right panel
// (⌘E) opens beside it like in a chat, offering what needs no thread: Ghost docs.
function RoutinesRoute() {
  const gt = useGT();
  const target = Route.useSearch();
  const [scope, setScope] = useState<SettingsScopeSearch>({});
  const contentArea = workspaceAreaProps("routines", 1, gt`Routines`);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const environmentId = usePrimaryEnvironmentId();
  const panelRef = ROUTINES_PANEL_REF;
  const panelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, panelRef),
  );
  const selectedSurface = useRightPanelStore((state) =>
    selectSelectedRightPanelSurface(state.byThreadKey, panelRef),
  );
  const { active: panelAnimationsActive, durationMs } = usePanelAnimationSettings();
  const presence = usePanelPresence(
    panelState.isOpen && environmentId !== null,
    { activeSurface: selectedSurface, surfaces: panelState.surfaces },
    panelAnimationsActive,
    panelRef.threadId,
    durationMs,
  );
  const renderedSurface = presence.value?.activeSurface ?? null;

  const toggleRightPanel = () => useRightPanelStore.getState().toggleVisibility(panelRef);
  const closeSurface = (surface: RightPanelSurface) =>
    useRightPanelStore.getState().closeSurface(panelRef, surface.id);

  const onRightPanelKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isCommandPaletteOpen() || environmentId === null) return;
    const command = resolveShortcutCommand(event, keybindings, {
      context: { ...getShortcutContext(), rightPanelOpen: panelState.isOpen },
    });
    if (command !== "rightPanel.toggle") return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) toggleRightPanel();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the document right panel shortcut
  useEffect(() => {
    document.addEventListener("keydown", onRightPanelKeyDown);
    return () => document.removeEventListener("keydown", onRightPanelKeyDown);
  }, []);

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="relative flex min-h-0 flex-1">
        <div {...contentArea} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          <WorkspacePageHeader
            electron={isElectron}
            reserveNativeControls={!panelState.isOpen}
            className="border-b border-border"
          >
            <WorkspaceBreadcrumb ariaLabel={gt`Routines`}>
              <WorkspaceBreadcrumbItem current className="truncate">
                <h1 className="truncate">
                  <T>Routines</T>
                </h1>
              </WorkspaceBreadcrumbItem>
            </WorkspaceBreadcrumb>
            <div className="min-w-0 flex-1" />
            <div
              className="flex items-center gap-1 [-webkit-app-region:no-drag]"
              data-workspace-titlebar-controls
            >
              <PanelLayoutControls
                showTerminalControl={false}
                showThreadPanelControl={false}
                terminalAvailable={false}
                terminalOpen={false}
                terminalShortcutLabel={null}
                threadPanelOpen={false}
                threadPanelPresentation="inline"
                threadPanelShortcutLabel={null}
                onToggleThreadPanel={() => undefined}
                rightPanelAvailable={environmentId !== null}
                rightPanelOpen={panelState.isOpen}
                rightPanelShortcutLabel={shortcutLabelForCommand(keybindings, "rightPanel.toggle")}
                onToggleTerminal={() => undefined}
                onToggleRightPanel={toggleRightPanel}
              />
            </div>
          </WorkspacePageHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            <SettingsScopeProvider search={scope} onChange={setScope}>
              <ScheduledTasksSettings {...target} />
            </SettingsScopeProvider>
          </div>
        </div>

        {presence.present && environmentId !== null ? (
          <RightPanelTabs
            mode="inline"
            open={panelState.isOpen}
            keybindings={keybindings}
            getShortcutContext={getShortcutContext}
            // The chat panel's width: its own key opened at half the window, clamped to the
            // widest the panel can go, every time.
            widthStorageKey="t3code:preview-panel-width"
            surfaces={presence.value?.surfaces ?? []}
            environmentId={environmentId}
            activeSurfaceId={renderedSurface?.id ?? null}
            pendingSurfaceIds={EMPTY_SET}
            previewSessions={EMPTY_RECORD}
            desktopByTabId={EMPTY_RECORD}
            terminalLabelsById={EMPTY_MAP}
            onActivate={(surface) =>
              useRightPanelStore.getState().activateSurface(panelRef, surface.id)
            }
            onCloseSurface={closeSurface}
            onCloseSelectedSurfaces={(surfaces) =>
              useRightPanelStore.getState().closeSurfaces(
                panelRef,
                surfaces.map((surface) => surface.id),
              )
            }
            onCloseOtherSurfaces={(surface) =>
              useRightPanelStore.getState().closeOtherSurfaces(panelRef, surface.id)
            }
            onCloseSurfacesToRight={(surface) =>
              useRightPanelStore.getState().closeSurfacesToRight(panelRef, surface.id)
            }
            onCloseAllSurfaces={() => useRightPanelStore.getState().closeAllSurfaces(panelRef)}
            onMoveSurfaces={(surfaceIds, targetId) =>
              useRightPanelStore.getState().moveSurfaces(panelRef, surfaceIds, targetId)
            }
            onCopyFilePath={() => undefined}
            onAddBrowser={() => undefined}
            onAddBrowserInProfile={() => undefined}
            onAddTerminal={() => undefined}
            onAddDiff={() => undefined}
            onAddFiles={() => undefined}
            onAddPullRequest={() => undefined}
            onAddPullRequests={() => undefined}
            onAddDevice={() => undefined}
            onAddDocs={() => useRightPanelStore.getState().open(panelRef, "docs")}
            browserAvailable={false}
            terminalAvailable={false}
            diffAvailable={false}
            filesAvailable={false}
            pullRequestAvailable={false}
            pullRequestsAvailable={false}
            deviceAvailable={false}
            hideUnavailableSurfaces
          >
            {renderedSurface?.kind === "docs" ? (
              <DocsPanelList
                environmentId={environmentId}
                onOpen={(docId) =>
                  useRightPanelStore
                    .getState()
                    .openDoc(panelRef, docId, { replaceSurfaceId: renderedSurface.id })
                }
              />
            ) : renderedSurface?.kind === "doc" ? (
              <DocPanel
                key={`${environmentId}:${renderedSurface.id}`}
                environmentId={environmentId}
                docId={renderedSurface.docId}
                onShowList={() =>
                  useRightPanelStore.getState().showDocsList(panelRef, renderedSurface.id)
                }
                onRenamed={(newId) =>
                  useRightPanelStore
                    .getState()
                    .openDoc(panelRef, newId, { replaceSurfaceId: renderedSurface.id })
                }
                onOpenDoc={(id) =>
                  useRightPanelStore
                    .getState()
                    .openDoc(panelRef, id, { replaceSurfaceId: renderedSurface.id })
                }
                onClose={() => closeSurface(renderedSurface)}
              />
            ) : null}
          </RightPanelTabs>
        ) : null}
      </div>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/routines")({
  validateSearch: validateScheduledTasksSearch,
  component: RoutinesRoute,
});
