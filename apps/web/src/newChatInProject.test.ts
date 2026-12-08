import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { describe, expect, it } from "vite-plus/test";

import { resolveShortcutCommand, type ShortcutEventLike } from "./keybindings";
import {
  newChatInProjectCommandByGroupKey,
  newChatInProjectIndexFromCommand,
  resolveNewChatInProjectTarget,
} from "./newChatInProject";
import { buildSidebarProjectSnapshots } from "./sidebarProjectGrouping";
import type { Project } from "./types";

const LOCAL = EnvironmentId.make("local");

function project(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id: ProjectId.make(id),
    environmentId: LOCAL,
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
    ...overrides,
  };
}

function groups() {
  const [alpha, beta, gamma, scratch, archived] = buildSidebarProjectSnapshots({
    projects: [
      project("alpha"),
      project("beta"),
      project("gamma"),
      project("scratch", { isScratch: true }),
      project("old"),
    ],
    groupScratchProjects: true,
    settings: { sidebarProjectGroupingMode: "separate", sidebarProjectGroupingOverrides: {} },
    primaryEnvironmentId: LOCAL,
    resolveEnvironmentLabel: () => null,
  });
  return [alpha!, { ...beta!, pinned: true }, gamma!, scratch!, { ...archived!, archived: true }];
}

function keyEvent(overrides: Partial<ShortcutEventLike>): ShortcutEventLike {
  return { key: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...overrides };
}

describe("new chat in project", () => {
  it("numbers open projects pinned first, skipping scratch and archived ones", () => {
    const [alpha, beta, gamma] = groups();
    expect([...newChatInProjectCommandByGroupKey(groups())]).toEqual([
      [beta!.projectKey, "chat.newInProject.1"],
      [alpha!.projectKey, "chat.newInProject.2"],
      [gamma!.projectKey, "chat.newInProject.3"],
    ]);
  });

  it("starts the numbered project and leaves numbers without a project unclaimed", () => {
    expect(
      resolveNewChatInProjectTarget({ groups: groups(), index: 2, preferredProjectRef: null }),
    ).toEqual({ environmentId: LOCAL, projectId: ProjectId.make("gamma") });
    expect(
      resolveNewChatInProjectTarget({ groups: groups(), index: 3, preferredProjectRef: null }),
    ).toBeNull();
  });

  it("binds ⌥⌘1–9 by default without taking ⌘1–9 from thread jumps", () => {
    const options = { platform: "MacIntel", context: { isDesktop: true, terminalFocus: false } };
    const command = resolveShortcutCommand(
      keyEvent({ key: "¡", code: "Digit1", metaKey: true, altKey: true }),
      DEFAULT_RESOLVED_KEYBINDINGS,
      options,
    );
    expect(command).toBe("chat.newInProject.1");
    expect(newChatInProjectIndexFromCommand(command ?? "")).toBe(0);
    expect(
      resolveShortcutCommand(
        keyEvent({ key: "9", code: "Digit9", metaKey: true }),
        DEFAULT_RESOLVED_KEYBINDINGS,
        options,
      ),
    ).toBe("thread.jump.9");
  });
});
