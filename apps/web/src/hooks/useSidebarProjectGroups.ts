import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, SidebarProjectSortOrder } from "@t3tools/contracts";
import { useMessages } from "gt-react";

import { orderItemsByPreferredIds, sortSidebarV2ProjectGroups } from "../components/Sidebar.logic";
import {
  getProjectOrderKey,
  type ProjectGroupingSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { m, type MessageResolver } from "../i18n/messages";
import { buildSidebarProjectSnapshots } from "../sidebarProjectGrouping";
import {
  readPrimaryEnvironmentId,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "../state/environments";
import {
  readDelegatedUnderParent,
  readProjects,
  readThreadShells,
  useDelegatedUnderParent,
  useProjects,
  useQuietThreadShells,
} from "../state/entities";
import { legacyProjectCwdPreferenceKey, useUiStateStore } from "../uiStateStore";
import { getClientSettings, useClientSettings } from "./useSettings";

function buildSidebarProjectGroups(
  input: {
    projects: ReadonlyArray<EnvironmentProject>;
    threads: ReadonlyArray<EnvironmentThreadShell>;
    delegatedUnderParent: ReadonlySet<string>;
    projectOrder: ReadonlyArray<string>;
    sortOrder: SidebarProjectSortOrder;
    groupingSettings: ProjectGroupingSettings;
    primaryEnvironmentId: EnvironmentId | null;
    resolveEnvironmentLabel: (environmentId: EnvironmentId) => string | null;
  },
  resolve: MessageResolver,
) {
  const orderedProjects = orderItemsByPreferredIds({
    items: input.projects,
    preferredIds: input.projectOrder,
    getId: getProjectOrderKey,
    getPreferenceIds: (project) => [
      getProjectOrderKey(project),
      legacyProjectCwdPreferenceKey(project.workspaceRoot),
    ],
  });
  const unsortedGroups = buildSidebarProjectSnapshots(
    {
      projects: input.sortOrder === "manual" ? orderedProjects : input.projects,
      groupScratchProjects: true,
      settings: input.groupingSettings,
      primaryEnvironmentId: input.primaryEnvironmentId,
      resolveEnvironmentLabel: input.resolveEnvironmentLabel,
    },
    resolve,
  );
  return sortSidebarV2ProjectGroups(
    unsortedGroups,
    input.threads,
    input.sortOrder,
    input.delegatedUnderParent,
  );
}

export function useSidebarProjectGroups() {
  const projects = useProjects();
  // Activity order lags a running thread's streaming ticks until its next
  // real change; reading every tick re-rendered the whole sidebar with it.
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const projectOrder = useUiStateStore((store) => store.projectOrder);
  const sortOrder = useClientSettings((s) => s.sidebarProjectSortOrder);
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const environments = useEnvironmentIdentities();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const resolve = useMessages();
  const labels = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  return buildSidebarProjectGroups(
    {
      projects,
      threads,
      delegatedUnderParent,
      projectOrder,
      sortOrder,
      groupingSettings,
      primaryEnvironmentId,
      resolveEnvironmentLabel: (environmentId) => labels.get(environmentId) ?? null,
    },
    resolve,
  );
}

/** The sidebar's project groups read at event time, for shortcuts; labels are left out. */
export function readSidebarProjectGroups() {
  const settings = getClientSettings();
  return buildSidebarProjectGroups(
    {
      projects: readProjects(),
      threads: readThreadShells(),
      delegatedUnderParent: readDelegatedUnderParent(),
      projectOrder: useUiStateStore.getState().projectOrder,
      sortOrder: settings.sidebarProjectSortOrder,
      groupingSettings: selectProjectGroupingSettings(settings),
      primaryEnvironmentId: readPrimaryEnvironmentId(),
      resolveEnvironmentLabel: () => null,
    },
    m,
  );
}
