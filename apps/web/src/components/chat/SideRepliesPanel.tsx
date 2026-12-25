import { ArrowUpIcon, CheckIcon, MessagesSquareIcon, XIcon } from "lucide-react";
import { T, useGT } from "gt-react";

import { cn } from "~/lib/utils";
import { markdownProseDirection } from "~/textDirection";
import type { SideReplyEntry } from "../../sideReplyStore";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** Messages sent while the agent works, with their side replies. Nothing here is in the turn until steered. */
export function SideRepliesPanel(props: {
  readonly entries: ReadonlyArray<SideReplyEntry>;
  readonly running: boolean;
  readonly canOperateThread: boolean;
  readonly cwd: string | undefined;
  readonly onSteer: (entryId: string, which: "question" | "proposal") => void;
  readonly onDismiss: (entryId: string) => void;
  readonly onClear: () => void;
}) {
  const gt = useGT();
  if (props.entries.length === 0) return null;

  const steerButton = (entry: SideReplyEntry, which: "question" | "proposal") => {
    if (entry.steered[which]) {
      return (
        <span className="flex items-center gap-1 px-1 text-2xs text-muted-foreground">
          <CheckIcon aria-hidden className="size-3" />
          <T>Sent to the task</T>
        </span>
      );
    }
    if (!props.canOperateThread) return null;
    return (
      <SharedTooltipTrigger
        render={<span className="flex shrink-0" />}
        label={
          props.running ? gt`Send this into the running task` : gt`Start a turn with this message`
        }
      >
        <Button size="xs" variant="ghost-muted" onClick={() => props.onSteer(entry.id, which)}>
          <ArrowUpIcon />
          {props.running ? <T>Steer</T> : <T>Send</T>}
        </Button>
      </SharedTooltipTrigger>
    );
  };

  return (
    <section
      aria-label={gt`Side chat`}
      data-side-replies="true"
      className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-3 pb-4"
    >
      <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <MessagesSquareIcon aria-hidden className="size-3" />
        <span className="flex-1">
          <T>Side chat · not in the task until you steer it</T>
        </span>
        <Button size="xs" variant="ghost-muted" onClick={props.onClear}>
          <T>Clear</T>
        </Button>
      </div>
      <ol className="flex flex-col gap-3">
        {props.entries.map((entry) => (
          <li key={entry.id} className="group/side flex flex-col gap-1.5">
            <div className="flex flex-col items-end gap-1">
              <div className="max-w-[80%] rounded-2xl bg-muted/60 px-3 py-2 text-sm text-foreground">
                <p
                  className="whitespace-pre-wrap wrap-anywhere"
                  dir={markdownProseDirection(entry.question)}
                >
                  {entry.question}
                </p>
              </div>
              <div className="flex items-center gap-0.5 text-muted-foreground">
                {steerButton(entry, "question")}
                <SharedTooltipTrigger
                  render={
                    <span className="flex shrink-0 opacity-0 transition-opacity duration-200 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/side:opacity-100" />
                  }
                  label={gt`Remove from the side chat`}
                >
                  <Button
                    size="icon-xs"
                    variant="ghost-muted"
                    aria-label={gt`Remove from the side chat`}
                    onClick={() => props.onDismiss(entry.id)}
                  >
                    <XIcon />
                  </Button>
                </SharedTooltipTrigger>
              </div>
            </div>
            <div className="flex max-w-[90%] flex-col gap-2 border-s-2 border-border ps-3">
              {entry.status === "asking" ? (
                <p className="text-sm text-muted-foreground">
                  <T>Answering beside the task…</T>
                </p>
              ) : entry.status === "failed" ? (
                <p className="text-sm text-muted-foreground">
                  {entry.error ?? gt`No answer came back.`}
                </p>
              ) : entry.response ? (
                <ChatMarkdown
                  text={entry.response}
                  cwd={props.cwd}
                  className={cn("text-sm leading-relaxed text-foreground/90")}
                />
              ) : null}
              {entry.proposal !== null ? (
                <div className="flex flex-col gap-1.5 rounded-xl border border-border px-3 py-2">
                  <p className="text-2xs text-muted-foreground">
                    <T>To pass on to the task</T>
                  </p>
                  <p
                    className="whitespace-pre-wrap text-sm wrap-anywhere text-foreground"
                    dir={markdownProseDirection(entry.proposal)}
                  >
                    {entry.proposal}
                  </p>
                  <div className="flex justify-end">{steerButton(entry, "proposal")}</div>
                </div>
              ) : null}
              {entry.status === "answered" && entry.error ? (
                <p className="text-2xs text-destructive-foreground">{entry.error}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
