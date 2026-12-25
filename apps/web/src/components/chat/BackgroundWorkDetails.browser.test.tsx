import "~/index.css";
import {
  EnvironmentId,
  NodeId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
vi.mock(import("./CommandOutputPanel"), () => ({
  useCommandOutputStreaming: () => true,
  CommandOutputPanel: () => <div>Command output stream</div>,
}));

import { render } from "../../../test/render";
import { backgroundWorkNowItem } from "./ThreadActivityBanners";
import type { ThreadNowItem } from "./ThreadNow";
import { ComposerActivityPill } from "./ComposerActivityPill";

function Pill({ work }: { work: ThreadNowItem | null }) {
  return (
    <div className="relative mt-96" style={{ width: 560 }}>
      <ComposerActivityPill
        environmentId={EnvironmentId.make("test")}
        runId={null}
        working={false}
        compacting={false}
        startup={null}
        startedAt={null}
        items={[]}
        subagents={[]}
        checkpoints={[]}
        workspaceRoot="/work"
        work={work}
        onQuestionHost={null}
        onOpenSubagents={undefined}
        onOpenChanges={undefined}
        scroll={null}
      />
    </div>
  );
}

it("offers to open a subagent running in a linked environment", async () => {
  const remoteItemId = TurnItemId.make("subagent-item-1");
  await using _screen = await render(
    <Pill
      work={backgroundWorkNowItem({
        environmentId: EnvironmentId.make("mac"),
        threadId: ThreadId.make("parent"),
        tasks: [
          {
            taskId: "remote-task",
            itemId: remoteItemId,
            kind: "subagent",
            description: "Implement Anzen",
          },
        ],
        turnItems: [
          {
            id: remoteItemId,
            threadId: ThreadId.make("parent"),
            runId: null,
            nodeId: null,
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: 1,
            status: "running",
            title: "Implement Anzen",
            startedAt: null,
            completedAt: null,
            updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
            type: "subagent",
            subagentId: NodeId.make("subagent-1"),
            origin: "app_owned",
            driver: ProviderDriverKind.make("remote"),
            providerInstanceId: ProviderInstanceId.make("remote"),
            childThreadId: null,
            remoteChild: {
              environmentId: EnvironmentId.make("boat"),
              threadId: ThreadId.make("remote-child"),
              label: "Boat",
            },
            prompt: "",
            result: null,
          },
        ],
        stopDisabled: false,
        stopping: false,
        onStop: async () => undefined,
        onOpenThread: () => undefined,
      })}
    />,
  );
  await page.getByRole("button", { expanded: false }).click();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Open subagent" })).toBeVisible();
});

it("unfolds the command and its output inside the pill, and folds them again", async () => {
  await using _screen = await render(
    <Pill
      work={backgroundWorkNowItem({
        environmentId: EnvironmentId.make("test"),
        threadId: ThreadId.make("thread"),
        tasks: [
          {
            taskId: "shell-task",
            itemId: TurnItemId.make("shell-item"),
            kind: "command",
            description: "sleep 600 && echo done",
            command: "sleep 600 && echo done",
            awaited: true,
          },
        ],
        // A running command whose output can stream, as OpenCode reports a background shell.
        turnItems: [
          {
            id: TurnItemId.make("shell-item"),
            threadId: ThreadId.make("thread"),
            runId: null,
            nodeId: null,
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: 1,
            status: "running",
            title: null,
            startedAt: null,
            completedAt: null,
            updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
            type: "command_execution",
            input: "sleep 600 && echo done",
          },
        ],
        stopDisabled: false,
        stopping: false,
        onStop: async () => undefined,
        onOpenThread: () => undefined,
      })}
    />,
  );
  await page.getByRole("button", { name: "Waiting · sleep 600 && echo done" }).click();
  await expect.element(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  const output = page.getByText("Command output stream");
  await expect.element(output).not.toBeInTheDocument();

  const details = page.getByRole("button", { name: "Details", exact: true });
  await details.click();
  await expect.element(output).toBeVisible();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await details.click();
  await expect.element(output).not.toBeInTheDocument();
});
