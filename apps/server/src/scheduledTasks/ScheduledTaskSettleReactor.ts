import {
  backgroundWorkHoldsCompletion,
  turnItemUpdateCanEndBackgroundWork,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import {
  CommandId,
  isOrchestrationV2WorkActive,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type ScheduledTask,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import { forkParked } from "../serverActivation.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";

/** Matches the message id ScheduledTaskService gives each run: `scheduled-task-message:<task id>:…`. */
const ROUTINE_MESSAGE_PREFIX = "scheduled-task-message:";

/**
 * The routine whose run this is. Task ids may contain colons, so the longest
 * id that prefixes the message id wins.
 */
export function routineForRun(
  run: Pick<OrchestrationV2Run, "userMessageId">,
  tasks: ReadonlyArray<Pick<ScheduledTask, "id" | "settleWhenDone">>,
): Pick<ScheduledTask, "id" | "settleWhenDone"> | null {
  if (!run.userMessageId.startsWith(ROUTINE_MESSAGE_PREFIX)) return null;
  const rest = run.userMessageId.slice(ROUTINE_MESSAGE_PREFIX.length);
  let match: Pick<ScheduledTask, "id" | "settleWhenDone"> | null = null;
  for (const task of tasks) {
    if (!rest.startsWith(`${task.id}:`)) continue;
    if (match === null || task.id.length > match.id.length) match = task;
  }
  return match;
}

/** Retries per run while background work holds the settle; each retry is a new command id. */
const MAX_SETTLE_RETRIES = 20;

/**
 * Whether this event can be the end of background work on its thread (the same
 * signals the auto-settle sweep waits on), so a held settle is worth retrying.
 */
function eventCanEndBackgroundWork(event: OrchestrationV2DomainEvent): boolean {
  switch (event.type) {
    case "provider-session.detached":
    case "run.background-work-cancelled":
      return true;
    case "subagent.updated":
      return !isOrchestrationV2WorkActive(event.payload.status);
    case "provider-thread.updated":
      return !backgroundWorkHoldsCompletion(event.payload.pendingBackgroundTasks ?? []);
    case "turn-item.updated":
      return turnItemUpdateCanEndBackgroundWork(event.payload);
    case "provider-session.updated":
      return event.payload.status !== "starting" && event.payload.status !== "running";
    default:
      return false;
  }
}

/**
 * Ghost: a snoozed routine (`settleWhenDone`) settles its chat when a run completes, so it
 * lands in Settled, not Done. Failed or stopped runs stay in Done. A settle refused while
 * background work winds down is retried when that work ends.
 */
export const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
  // Snoozed routine runs whose settle was refused, by thread. Events run one at a time.
  const held = new Map<ThreadId, { readonly run: OrchestrationV2Run; readonly attempt: number }>();

  const dispatchSettle = (run: OrchestrationV2Run, attempt: number) =>
    orchestrator
      .dispatch({
        type: "thread.settle",
        // One settle per completed run (and retry), even across duplicate events.
        commandId: CommandId.make(
          `server:routine-settle:${run.threadId}:${run.id}${attempt === 0 ? "" : `:retry:${attempt}`}`,
        ),
        threadId: run.threadId,
        expectedLatestRunId: run.id,
      })
      .pipe(
        Effect.tap(() => Effect.sync(() => held.delete(run.threadId))),
        Effect.catch((cause) =>
          Effect.gen(function* () {
            if (attempt < MAX_SETTLE_RETRIES) {
              held.set(run.threadId, { run, attempt: attempt + 1 });
            } else {
              held.delete(run.threadId);
            }
            yield* Effect.logInfo("snoozed routine settle held", {
              threadId: run.threadId,
              attempt,
              cause,
            });
          }),
        ),
      );

  const settleIfSnoozed = Effect.fn("ScheduledTaskSettleReactor.settleIfSnoozed")(
    function* (run: OrchestrationV2Run) {
      const retry = held.get(run.threadId);
      if (retry?.run.id === run.id) return yield* dispatchSettle(run, retry.attempt);
      const { tasks } = yield* scheduledTasks.list();
      const task = routineForRun(run, tasks);
      if (task?.settleWhenDone !== true) return;
      yield* dispatchSettle(run, 0);
    },
    (effect, run) =>
      effect.pipe(
        Effect.catch((cause) =>
          Effect.logInfo("snoozed routine settle skipped", { threadId: run.threadId, cause }),
        ),
      ),
  );

  const processEvent = (event: OrchestrationV2DomainEvent): Effect.Effect<void> => {
    if (event.type === "run.updated") {
      if (
        event.payload.status === "completed" &&
        event.payload.userMessageId.startsWith(ROUTINE_MESSAGE_PREFIX)
      ) {
        return settleIfSnoozed(event.payload);
      }
      // A newer run (the user's own message, say) takes the chat back; stop waiting.
      if (held.get(event.threadId)?.run.id !== event.payload.id) held.delete(event.threadId);
      return Effect.void;
    }
    if (
      event.type === "thread.settled" ||
      event.type === "thread.archived" ||
      event.type === "thread.deleted"
    ) {
      held.delete(event.threadId);
      return Effect.void;
    }
    const retry = held.get(event.threadId);
    return retry !== undefined && eventCanEndBackgroundWork(event)
      ? dispatchSettle(retry.run, retry.attempt)
      : Effect.void;
  };

  const start = Effect.fn("ScheduledTaskSettleReactor.start")(function* () {
    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, processEvent).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Snoozed routine settle stream failed", { cause }),
        ),
      ),
    );
  });
  return { start };
});
