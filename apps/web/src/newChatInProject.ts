import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import {
  NEW_CHAT_IN_PROJECT_KEYBINDING_COMMANDS,
  type NewChatInProjectKeybindingCommand,
  type ScopedProjectRef,
} from "@t3tools/contracts";

import {
  buildSidebarProjectPickerEntries,
  type SidebarProjectSnapshot,
} from "./sidebarProjectGrouping";

export function newChatInProjectIndexFromCommand(command: string): number | null {
  const index = NEW_CHAT_IN_PROJECT_KEYBINDING_COMMANDS.indexOf(
    command as NewChatInProjectKeybindingCommand,
  );
  return index === -1 ? null : index;
}

/**
 * The projects ⌥⌘1–9 number: the sidebar's open projects, pinned first, in its sort order.
 * The scratch "No project" group has its own shortcut, so it takes no number.
 */
function newChatInProjectGroups<
  TGroup extends {
    readonly pinned: boolean;
    readonly archived: boolean;
    readonly isScratch?: true;
  },
>(groups: ReadonlyArray<TGroup>): TGroup[] {
  return pickableProjectGroups(groups).filter((group) => group.isScratch !== true);
}

/** Keyed by project group, so a list in another order can show each project's number. */
export function newChatInProjectCommandByGroupKey(
  groups: ReadonlyArray<SidebarProjectSnapshot>,
): ReadonlyMap<string, NewChatInProjectKeybindingCommand> {
  return new Map(
    newChatInProjectGroups(groups).flatMap((group, index) => {
      const command = NEW_CHAT_IN_PROJECT_KEYBINDING_COMMANDS[index];
      return command ? [[group.projectKey, command] as const] : [];
    }),
  );
}

/** The member a new chat opens in: the current one when the group holds it, as the folder "+" does. */
export function resolveNewChatInProjectTarget(input: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly index: number;
  readonly preferredProjectRef: ScopedProjectRef | null;
}): ScopedProjectRef | null {
  const group = newChatInProjectGroups(input.groups)[input.index];
  if (!group) return null;
  const [entry] = buildSidebarProjectPickerEntries({
    groups: [group],
    preferredProjectRef: input.preferredProjectRef,
  });
  return entry ? scopeProjectRef(entry.targetProject.environmentId, entry.targetProject.id) : null;
}
