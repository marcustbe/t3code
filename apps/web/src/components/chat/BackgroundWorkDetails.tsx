import {
  type EnvironmentId,
  type OrchestrationV2PendingBackgroundTask,
  type OrchestrationV2RemoteTaskChild,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { T, useGT } from "gt-react";

import { useSideThreadTrigger } from "../../hooks/useSideThreadTrigger";
import { useLinkedThreadOpener } from "../../state/linkedThreadView";
import { Button } from "../ui/button";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandBlock } from "./ShellCommandBlock";

function RemoteSubagentOpenButton(props: {
  readonly parentRef: ScopedThreadRef;
  readonly remoteChild: OrchestrationV2RemoteTaskChild;
  readonly title: string;
}) {
  const opener = useLinkedThreadOpener(props.parentRef, props.remoteChild, props.title);
  const trigger = useSideThreadTrigger();
  if (!opener) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      {...trigger((intent) => opener.open(intent), { panel: opener.mode === "linked" })}
    >
      <T>Open subagent</T>
    </Button>
  );
}

/** What the pill above the composer unfolds under background work. */
export function BackgroundWorkDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>;
  readonly turnItems: ThreadStructure["turnItems"];
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}) {
  const gt = useGT();
  const trigger = useSideThreadTrigger();
  const kindLabel = (kind: string) => {
    switch (kind) {
      case "subagent":
        return gt({ context: "kind of background work" })`subagent`;
      case "command":
        return gt({ context: "kind of background work" })`command`;
      case "monitor":
        return gt({ context: "kind of background work" })`monitor`;
      case "background_task":
        return gt({ context: "kind of background work" })`background task`;
      default:
        return kind.replaceAll("_", " ");
    }
  };
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const parentRef = scopeThreadRef(props.environmentId, props.threadId);
  const sections = props.tasks.map((task) => {
    const item = props.turnItems.findLast((candidate) =>
      task.itemId === undefined
        ? (candidate.nativeItemRef?.nativeId || candidate.id) === (task.nativeItemId ?? task.taskId)
        : candidate.id === task.itemId,
    );
    const command = task.command ?? (item?.type === "command_execution" ? item.input : undefined);
    const description = task.description?.trim();
    const describedApart = !!description && description !== command?.trim();
    const title = describedApart
      ? description
      : command
        ? gt({ context: "title of a background shell command" })`Command`
        : kindLabel(task.kind);
    const itemId = task.itemId ?? (item?.type === "command_execution" ? item.id : undefined);
    const outputItemId = itemId && streamsOutput && item?.status === "running" ? itemId : undefined;
    const childThreadId = task.kind === "subagent" ? task.childThreadId : undefined;
    const remoteChild =
      task.kind === "subagent" && item?.type === "subagent" ? item.remoteChild : undefined;
    return {
      task,
      item,
      command,
      title,
      outputItemId,
      childThreadId,
      remoteChild,
    };
  });
  return (
    <div className="flex max-h-72 flex-col gap-3 overflow-y-auto overscroll-contain">
      {sections.map(({ task, item, command, title, outputItemId, childThreadId, remoteChild }) => (
        <section key={task.taskId} className="flex flex-col gap-1.5">
          {/* A single task is already named by the line above. */}
          {sections.length > 1 ? (
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="min-w-0 truncate font-medium">{title}</h3>
              <span className="shrink-0 text-muted-foreground">
                {backgroundWorkHoldsCompletion([task])
                  ? gt({ context: "status of background work" })`Waiting`
                  : gt({ context: "status of background work" })`Running`}
              </span>
            </div>
          ) : null}
          {command ? (
            <div className="rounded-md bg-foreground/5 px-2.5 py-2 font-mono text-xs whitespace-pre-wrap break-words">
              <ShellCommandBlock command={command} />
            </div>
          ) : null}
          {outputItemId ? (
            <div className="font-mono text-xs whitespace-pre-wrap break-words">
              <CommandOutputPanel
                environmentId={props.environmentId}
                threadId={task.sourceThreadId ?? item?.threadId ?? props.threadId}
                itemId={outputItemId}
              />
            </div>
          ) : null}
          {childThreadId ? (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              {...trigger((intent) => props.onOpenThread(childThreadId, undefined, intent))}
            >
              <T>Open subagent</T>
            </Button>
          ) : remoteChild ? (
            <RemoteSubagentOpenButton
              parentRef={parentRef}
              remoteChild={remoteChild}
              title={title}
            />
          ) : null}
        </section>
      ))}
    </div>
  );
}
