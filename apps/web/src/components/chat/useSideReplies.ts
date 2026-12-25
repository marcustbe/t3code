import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { newMessageId } from "~/lib/utils";
import {
  SIDE_REPLY_STEER_NOTE,
  splitSideReplyProposal,
  useSideReplyStore,
  type SideReplyEntry,
} from "../../sideReplyStore";
import { sideQuestionEnvironment } from "../../state/sideQuestions";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";

const NO_ENTRIES: ReadonlyArray<SideReplyEntry> = [];
// Older exchanges add cost to every question and rarely help the next one.
const HISTORY_LIMIT = 10;

/**
 * Side replies: a message sent while the agent works is answered beside its turn and reaches the
 * turn only when steered.
 */
export function useSideReplies(input: {
  readonly environmentId: EnvironmentId;
  readonly activeThread: EnvironmentThreadShell | undefined;
  readonly running: boolean;
}) {
  const { environmentId, activeThread, running } = input;
  const gt = useGT();
  const threadKey = activeThread
    ? scopedThreadKey(scopeThreadRef(environmentId, activeThread.id))
    : null;
  const entries = useSideReplyStore((state) =>
    threadKey === null ? NO_ENTRIES : (state.threads[threadKey] ?? NO_ENTRIES),
  );
  const askSideQuestion = useAtomCommand(sideQuestionEnvironment.ask, { reportFailure: false });
  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });

  const failureMessage = (result: Parameters<typeof squashAtomCommandFailure>[0]) => {
    const error = squashAtomCommandFailure(result);
    return error instanceof Error && error.message ? error.message : gt`Something went wrong.`;
  };

  const ask = (question: string): boolean => {
    const trimmed = question.trim();
    if (!activeThread || threadKey === null || trimmed.length === 0) return false;
    const store = useSideReplyStore.getState();
    const history = (store.threads[threadKey] ?? [])
      .flatMap((entry) =>
        entry.status === "answered" && entry.response !== null
          ? [
              {
                question: entry.question,
                response:
                  entry.proposal === null
                    ? entry.response
                    : `${entry.response}\nSTEER: ${entry.proposal}`,
              },
            ]
          : [],
      )
      .slice(-HISTORY_LIMIT);
    const id: string = newMessageId();
    store.add(threadKey, {
      id,
      question: trimmed,
      status: "asking",
      response: null,
      error: null,
      proposal: null,
      steered: { question: false, proposal: false },
      createdAt: new Date().toISOString(),
    });
    void askSideQuestion({
      environmentId,
      input: { threadId: activeThread.id, question: trimmed + SIDE_REPLY_STEER_NOTE, history },
    }).then((result) => {
      const update = useSideReplyStore.getState().update;
      if (result._tag === "Success") {
        const reply = result.value.response;
        if (reply === null) {
          update(threadKey, id, { status: "failed", error: gt`No answer came back.` });
          return;
        }
        const { text, proposal } = splitSideReplyProposal(reply);
        update(threadKey, id, { status: "answered", response: text, proposal });
        return;
      }
      update(threadKey, id, {
        status: "failed",
        error: isAtomCommandInterrupted(result) ? gt`Cancelled.` : failureMessage(result),
      });
    });
    return true;
  };

  const steer = async (entryId: string, which: "question" | "proposal") => {
    if (!activeThread || threadKey === null) return;
    const entry = useSideReplyStore
      .getState()
      .threads[threadKey]?.find((candidate) => candidate.id === entryId);
    const text = which === "question" ? entry?.question : entry?.proposal;
    if (!entry || !text) return;
    const update = useSideReplyStore.getState().update;
    update(threadKey, entryId, { steered: { ...entry.steered, [which]: true } });
    const createdAt = new Date().toISOString();
    const result = await startThreadTurn({
      environmentId,
      input: {
        threadId: activeThread.id,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        modelSelection: activeThread.modelSelection,
        runtimeMode: activeThread.runtimeMode,
        interactionMode: activeThread.interactionMode,
        dispatchMode: running ? "steer" : "auto",
        createdAt,
      },
    });
    if (result._tag === "Failure") {
      update(threadKey, entryId, {
        steered: entry.steered,
        error: isAtomCommandInterrupted(result) ? entry.error : failureMessage(result),
      });
    }
  };

  const dismiss = (entryId: string) => {
    if (threadKey !== null) useSideReplyStore.getState().remove(threadKey, entryId);
  };

  const clear = () => {
    if (threadKey !== null) useSideReplyStore.getState().clear(threadKey);
  };

  return { entries, ask, steer, dismiss, clear };
}

export type SideReplies = ReturnType<typeof useSideReplies>;
